use crate::config::cache_dir;
use crate::encoding::{
    build_audio_codec_args, build_container_mux_args, build_encoder_args, convert_to_gif,
    probe_media, resolve_encoder_name,
};
use crate::models::*;
use anyhow::{anyhow, Result};
use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::Path;
use std::process::{Command, Stdio};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

/// Start an embedded HTTP/1.1 Range server on 127.0.0.1 for smooth <video> seeking in WebKitGTK.
pub async fn start_media_server() -> Result<u16> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
    let port = listener.local_addr()?.port();

    tauri::async_runtime::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            tauri::async_runtime::spawn(async move {
                let mut buf = [0u8; 4096];
                let Ok(n) = socket.read(&mut buf).await else {
                    return;
                };
                if n == 0 {
                    return;
                }
                let req = String::from_utf8_lossy(&buf[..n]);
                let mut lines = req.lines();
                let first_line = lines.next().unwrap_or("");
                let mut parts = first_line.split_whitespace();
                let method = parts.next().unwrap_or("GET");
                let target = parts.next().unwrap_or("/");

                let mut range_header: Option<String> = None;
                for line in lines {
                    if let Some((k, v)) = line.split_once(':') {
                        if k.eq_ignore_ascii_case("range") {
                            range_header = Some(v.trim().to_string());
                        }
                    }
                }

                let raw_path = target
                    .split("path=")
                    .nth(1)
                    .unwrap_or("")
                    .split('&')
                    .next()
                    .unwrap_or("");
                let decoded_path = urlencoding::decode(raw_path)
                    .map(|s| s.into_owned())
                    .unwrap_or_default();

                let path = Path::new(&decoded_path);
                if decoded_path.is_empty() || !path.exists() || !path.is_file() {
                    let _ = socket
                        .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n")
                        .await;
                    return;
                }

                let Ok(mut file) = fs::File::open(path) else {
                    let _ = socket
                        .write_all(b"HTTP/1.1 500 Internal Server Error\r\nContent-Length: 0\r\n\r\n")
                        .await;
                    return;
                };
                let Ok(meta) = file.metadata() else {
                    return;
                };
                let total_len = meta.len();

                let mime = match path
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.to_lowercase())
                    .as_deref()
                {
                    Some("mp4") => "video/mp4",
                    Some("webm") => "video/webm",
                    Some("mkv") => "video/x-matroska",
                    Some("mov") => "video/quicktime",
                    Some("avi") => "video/x-msvideo",
                    Some("gif") => "image/gif",
                    Some("png") => "image/png",
                    Some("jpg") | Some("jpeg") => "image/jpeg",
                    Some("webp") => "image/webp",
                    Some("mp3") => "audio/mpeg",
                    Some("wav") => "audio/wav",
                    _ => "application/octet-stream",
                };

                let (status_line, start, end) = if let Some(rh) = range_header {
                    if let Some(spec) = rh.strip_prefix("bytes=") {
                        let (s_str, e_str) = spec.split_once('-').unwrap_or((spec, ""));
                        let s = s_str.parse::<u64>().unwrap_or(0).min(total_len.saturating_sub(1));
                        let e = if e_str.is_empty() {
                            (s + 2 * 1024 * 1024).min(total_len.saturating_sub(1))
                        } else {
                            e_str
                                .parse::<u64>()
                                .unwrap_or(total_len.saturating_sub(1))
                                .min(total_len.saturating_sub(1))
                        };
                        ("HTTP/1.1 206 Partial Content", s, e)
                    } else {
                        ("HTTP/1.1 200 OK", 0, total_len.saturating_sub(1))
                    }
                } else {
                    ("HTTP/1.1 200 OK", 0, total_len.saturating_sub(1))
                };

                let content_len = if total_len == 0 { 0 } else { end - start + 1 };
                let mut headers = format!(
                    "{status_line}\r\nContent-Type: {mime}\r\nAccept-Ranges: bytes\r\nContent-Length: {content_len}\r\nAccess-Control-Allow-Origin: *\r\n"
                );
                if status_line.contains("206") {
                    headers.push_str(&format!("Content-Range: bytes {start}-{end}/{total_len}\r\n"));
                }
                headers.push_str("\r\n");

                if socket.write_all(headers.as_bytes()).await.is_err() {
                    return;
                }

                if method == "HEAD" || content_len == 0 {
                    return;
                }

                let _ = file.seek(SeekFrom::Start(start));
                let mut remaining = content_len;
                let mut chunk = vec![0u8; 64 * 1024];
                while remaining > 0 {
                    let to_read = (remaining as usize).min(chunk.len());
                    match file.read(&mut chunk[..to_read]) {
                        Ok(0) | Err(_) => break,
                        Ok(read_n) => {
                            if socket.write_all(&chunk[..read_n]).await.is_err() {
                                break;
                            }
                            remaining -= read_n as u64;
                        }
                    }
                }
            });
        }
    });

    Ok(port)
}

/// Ensure non-WebKit-native containers (MKV/AVI) have a fast MP4 preview proxy for HTML5 <video>.
pub fn ensure_preview_playable(ffmpeg_path: &str, source_path: &str) -> Result<String> {
    let p = Path::new(source_path);
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default();

    if matches!(ext.as_str(), "mp4" | "webm" | "mov" | "gif") {
        return Ok(source_path.to_string());
    }

    let mut hasher = DefaultHasher::new();
    source_path.hash(&mut hasher);
    if let Ok(meta) = fs::metadata(p) {
        meta.len().hash(&mut hasher);
    }
    let hash = hasher.finish();
    let proxy_dir = cache_dir().join("previews");
    fs::create_dir_all(&proxy_dir)?;
    let proxy_path = proxy_dir.join(format!("preview_{hash:x}.mp4"));
    if proxy_path.exists() {
        return Ok(proxy_path.to_string_lossy().to_string());
    }

    let proxy_str = proxy_path.to_string_lossy().to_string();
    // Try stream copy first for MKV -> MP4 if H264/AAC compatible, else fast transcode
    let remux = Command::new(ffmpeg_path)
        .args([
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            source_path,
            "-c",
            "copy",
            "-movflags",
            "+faststart",
            &proxy_str,
        ])
        .output()?;

    if remux.status.success() {
        return Ok(proxy_str);
    }

    let transcode = Command::new(ffmpeg_path)
        .args([
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            source_path,
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-crf",
            "22",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            &proxy_str,
        ])
        .output()?;

    if !transcode.status.success() {
        return Err(anyhow!(
            "Failed to prepare preview proxy: {}",
            String::from_utf8_lossy(&transcode.stderr)
        ));
    }
    Ok(proxy_str)
}

/// Extract downsampled normalized waveform peaks (0.0..1.0) from a media file's first audio stream.
pub fn extract_waveform(ffmpeg_path: &str, media_path: &str, bins: usize) -> Result<Vec<f32>> {
    let bins = bins.clamp(32, 1024);
    let out = Command::new(ffmpeg_path)
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            media_path,
            "-vn",
            "-ac",
            "1",
            "-ar",
            "2000",
            "-f",
            "s16le",
            "pipe:1",
        ])
        .output()?;

    if !out.status.success() || out.stdout.is_empty() {
        return Ok(vec![0.0; bins]);
    }

    let samples: Vec<i16> = out
        .stdout
        .chunks_exact(2)
        .map(|c| i16::from_le_bytes([c[0], c[1]]))
        .collect();

    if samples.is_empty() {
        return Ok(vec![0.0; bins]);
    }

    let chunk_size = (samples.len() / bins).max(1);
    let mut peaks = Vec::with_capacity(bins);
    for chunk in samples.chunks(chunk_size).take(bins) {
        let max_amp = chunk
            .iter()
            .map(|&s| (s as i32).abs())
            .max()
            .unwrap_or(0) as f32
            / 32768.0;
        peaks.push(max_amp.clamp(0.0, 1.0));
    }
    while peaks.len() < bins {
        peaks.push(0.0);
    }
    Ok(peaks)
}

pub fn extract_audio_track(
    ffmpeg_path: &str,
    input_path: &str,
    output_path: &str,
    audio_format: &str,
) -> Result<()> {
    let codec_args = match audio_format.to_lowercase().as_str() {
        "mp3" => vec!["-c:a", "libmp3lame", "-b:a", "192k"],
        "wav" => vec!["-c:a", "pcm_s16le"],
        "flac" => vec!["-c:a", "flac"],
        "ogg" => vec!["-c:a", "libvorbis", "-q:a", "5"],
        _ => vec!["-c:a", "aac", "-b:a", "192k"],
    };

    let mut args = vec![
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        input_path,
        "-vn",
    ];
    args.extend(codec_args);
    args.push(output_path);

    let out = Command::new(ffmpeg_path).args(&args).output()?;
    if !out.status.success() {
        return Err(anyhow!(
            "Audio extraction failed: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }
    Ok(())
}

fn build_atempo_chain(speed: f64) -> String {
    let mut s = speed.clamp(0.25, 4.0);
    let mut parts = Vec::new();
    while s > 2.0 {
        parts.push("atempo=2.0".to_string());
        s /= 2.0;
    }
    while s < 0.5 {
        parts.push("atempo=0.5".to_string());
        s /= 0.5;
    }
    parts.push(format!("atempo={s:.4}"));
    parts.join(",")
}

fn resolve_default_font() -> String {
    if let Ok(out) = Command::new("fc-match")
        .args(["-f", "%{file}", "Sans"])
        .output()
    {
        if out.status.success() {
            let p = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !p.is_empty() && Path::new(&p).exists() {
                return p;
            }
        }
    }
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf".to_string()
}

fn escape_drawtext(text: &str) -> String {
    text.replace('\\', "\\\\")
        .replace(':', "\\:")
        .replace('\'', "\\'")
        .replace('%', "\\%")
}

pub fn export_editor_project(
    app: &AppHandle,
    ffmpeg_path: &str,
    ffprobe_path: &str,
    project: &EditorProject,
    options: &EditorExportOptions,
) -> Result<MediaMetadata> {
    let app_clone = app.clone();
    export_editor_project_with_progress(
        ffmpeg_path,
        ffprobe_path,
        project,
        options,
        move |pct| {
            let _ = app_clone.emit("editor-export-progress", pct);
        },
    )
}

pub fn export_editor_project_with_progress<F>(
    ffmpeg_path: &str,
    ffprobe_path: &str,
    project: &EditorProject,
    options: &EditorExportOptions,
    on_progress: F,
) -> Result<MediaMetadata>
where
    F: Fn(f64),
{
    if project.clips.is_empty() {
        return Err(anyhow!("Timeline has no clips to export"));
    }

    let work_dir = cache_dir()
        .join("editor_work")
        .join(uuid::Uuid::new_v4().to_string());
    fs::create_dir_all(&work_dir)?;

    let res = export_inner(
        &on_progress,
        ffmpeg_path,
        ffprobe_path,
        project,
        options,
        &work_dir,
    );
    let _ = fs::remove_dir_all(&work_dir);
    res
}

fn export_inner<F>(
    on_progress: &F,
    ffmpeg_path: &str,
    ffprobe_path: &str,
    project: &EditorProject,
    options: &EditorExportOptions,
    work_dir: &Path,
) -> Result<MediaMetadata>
where
    F: Fn(f64),
{
    // Probe first clip to determine canonical canvas size & fps if resize isn't specified
    let first_meta = probe_media(ffprobe_path, &project.clips[0].source_path, None)?;
    let base_w = project
        .resize_width
        .unwrap_or(first_meta.width.max(640))
        .max(64);
    let base_h = project
        .resize_height
        .unwrap_or(first_meta.height.max(360))
        .max(64);
    let canvas_w = base_w - (base_w % 2);
    let canvas_h = base_h - (base_h % 2);
    let target_fps = options
        .fps
        .unwrap_or_else(|| first_meta.fps.round().clamp(24.0, 120.0) as u32);

    // Step 1: Render each trimmed/speed-adjusted clip cleanly to normalized intermediate MKV
    let mut norm_clips = Vec::new();
    let mut total_timeline_secs = 0.0f64;

    for (idx, clip) in project.clips.iter().enumerate() {
        let meta = probe_media(ffprobe_path, &clip.source_path, None)?;
        let has_audio = !meta.audio_streams.is_empty();
        let trim_start = clip.trim_start.max(0.0);
        let trim_end = clip.trim_end.min(meta.duration_secs.max(0.1));
        let raw_dur = (trim_end - trim_start).max(0.1);
        let speed = clip.speed.clamp(0.25, 4.0);
        total_timeline_secs += raw_dur / speed;

        let seg_out = work_dir.join(format!("clip_{idx:03}.mkv"));
        let mut args = vec![
            "-y".to_string(),
            "-hide_banner".to_string(),
            "-loglevel".to_string(),
            "error".to_string(),
            "-ss".to_string(),
            format!("{trim_start:.3}"),
            "-t".to_string(),
            format!("{raw_dur:.3}"),
            "-i".to_string(),
            clip.source_path.clone(),
        ];

        if !has_audio {
            args.extend([
                "-f".into(),
                "lavfi".into(),
                "-t".into(),
                format!("{raw_dur:.3}"),
                "-i".into(),
                "anullsrc=channel_layout=stereo:sample_rate=48000".into(),
            ]);
        }

        let pts_factor = 1.0 / speed;
        let vf = format!(
            "setpts={pts_factor:.5}*PTS,fps={target_fps},scale={canvas_w}:{canvas_h}:force_original_aspect_ratio=decrease,pad={canvas_w}:{canvas_h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1"
        );
        let af = if clip.muted || !has_audio {
            format!("aresample=48000,{},volume=0", build_atempo_chain(speed))
        } else {
            format!(
                "aresample=48000,{},volume={:.3}",
                build_atempo_chain(speed),
                clip.volume.clamp(0.0, 4.0)
            )
        };

        args.extend([
            "-map".into(),
            "0:v:0".into(),
            "-map".into(),
            if has_audio { "0:a:0" } else { "1:a:0" }.into(),
            "-vf".into(),
            vf,
            "-af".into(),
            af,
            "-c:v".into(),
            "libx264".into(),
            "-preset".into(),
            "veryfast".into(),
            "-crf".into(),
            "15".into(),
            "-pix_fmt".into(),
            "yuv420p".into(),
            "-c:a".into(),
            "pcm_s16le".into(),
            seg_out.to_string_lossy().to_string(),
        ]);

        let out = Command::new(ffmpeg_path).args(&args).output()?;
        if !out.status.success() {
            return Err(anyhow!(
                "Failed preparing clip {}: {}",
                clip.label,
                String::from_utf8_lossy(&out.stderr)
            ));
        }
        norm_clips.push(seg_out);
    }

    on_progress(25.0f64);

    // Step 2: Concatenate clips if > 1
    let stitched = if norm_clips.len() == 1 {
        norm_clips[0].clone()
    } else {
        let list_path = work_dir.join("concat.txt");
        let mut content = String::new();
        for p in &norm_clips {
            let esc = p.to_string_lossy().replace('\'', "'\\''");
            content.push_str(&format!("file '{esc}'\n"));
        }
        fs::write(&list_path, content)?;
        let out_path = work_dir.join("stitched.mkv");
        let out = Command::new(ffmpeg_path)
            .args([
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                &list_path.to_string_lossy(),
                "-c",
                "copy",
                &out_path.to_string_lossy(),
            ])
            .output()?;
        if !out.status.success() {
            return Err(anyhow!(
                "Clip merge failed: {}",
                String::from_utf8_lossy(&out.stderr)
            ));
        }
        out_path
    };

    on_progress(45.0f64);

    // Step 3: Apply global transforms (range export, crop, rotate, fades, text, shapes, bg music)
    let range_start = project.export_range_start.unwrap_or(0.0).max(0.0);
    let range_end = project
        .export_range_end
        .unwrap_or(total_timeline_secs)
        .min(total_timeline_secs);
    let export_dur = (range_end - range_start).max(0.1);

    let mut vf_chain: Vec<String> = Vec::new();
    if let Some(crop) = &project.crop {
        if crop.enabled && crop.width >= 16 && crop.height >= 16 {
            let cw = crop.width - (crop.width % 2);
            let ch = crop.height - (crop.height % 2);
            vf_chain.push(format!("crop={cw}:{ch}:{}:{}", crop.x, crop.y));
        }
    }
    match project.rotation {
        90 => vf_chain.push("transpose=1".into()),
        180 => vf_chain.push("hflip,vflip".into()),
        270 => vf_chain.push("transpose=2".into()),
        _ => {}
    }
    if let (Some(rw), Some(rh)) = (project.resize_width, project.resize_height) {
        let w = rw.max(64) - (rw.max(64) % 2);
        let h = rh.max(64) - (rh.max(64) % 2);
        vf_chain.push(format!("scale={w}:{h}:flags=lanczos"));
    }

    // Shape overlays (drawbox)
    for shape in &project.shape_overlays {
        let color = shape.color.trim_start_matches('#');
        let fill = if shape.kind == "rect" {
            "fill".to_string()
        } else {
            shape.thickness.max(2).to_string()
        };
        vf_chain.push(format!(
            "drawbox=x=iw*{:.4}:y=ih*{:.4}:w=iw*{:.4}:h=ih*{:.4}:color=0x{color}@0.75:t={fill}:enable='between(t,{:.2},{:.2})'",
            shape.x_pct / 100.0,
            shape.y_pct / 100.0,
            shape.w_pct / 100.0,
            shape.h_pct / 100.0,
            shape.start_time,
            shape.end_time
        ));
    }

    // Text overlays (drawtext)
    if !project.text_overlays.is_empty() {
        let font = resolve_default_font();
        for txt in &project.text_overlays {
            let esc = escape_drawtext(&txt.text);
            let color = txt.color.trim_start_matches('#');
            let mut dt = format!(
                "drawtext=fontfile='{font}':text='{esc}':x=(w*{:.4}):y=(h*{:.4}):fontsize={}:fontcolor=0x{color}",
                txt.x_pct / 100.0,
                txt.y_pct / 100.0,
                txt.font_size.clamp(12, 180)
            );
            if let Some(bg) = &txt.bg_color {
                let bgc = bg.trim_start_matches('#');
                dt.push_str(&format!(":box=1:boxcolor=0x{bgc}@0.65:boxborderw=8"));
            }
            dt.push_str(&format!(
                ":enable='between(t,{:.2},{:.2})'",
                txt.start_time, txt.end_time
            ));
            vf_chain.push(dt);
        }
    }

    if project.video_fade_in > 0.05 {
        vf_chain.push(format!("fade=t=in:st=0:d={:.2}", project.video_fade_in));
    }
    if project.video_fade_out > 0.05 && export_dur > project.video_fade_out {
        let st = (export_dur - project.video_fade_out).max(0.0);
        vf_chain.push(format!(
            "fade=t=out:st={st:.2}:d={:.2}",
            project.video_fade_out
        ));
    }
    vf_chain.push("scale=trunc(iw/2)*2:trunc(ih/2)*2".into());

    // Audio chain + optional background music
    let mut af_parts: Vec<String> = Vec::new();
    let master_vol = if project.master_muted {
        0.0
    } else {
        project.master_volume.clamp(0.0, 4.0)
    };
    af_parts.push(format!("volume={master_vol:.3}"));
    if project.audio_fade_in > 0.05 {
        af_parts.push(format!("afade=t=in:st=0:d={:.2}", project.audio_fade_in));
    }
    if project.audio_fade_out > 0.05 && export_dur > project.audio_fade_out {
        let st = (export_dur - project.audio_fade_out).max(0.0);
        af_parts.push(format!(
            "afade=t=out:st={st:.2}:d={:.2}",
            project.audio_fade_out
        ));
    }

    let final_target = if options.format == OutputFormat::Gif {
        work_dir.join("pre_gif.mkv")
    } else {
        Path::new(&options.output_path).to_path_buf()
    };
    if let Some(parent) = final_target.parent() {
        fs::create_dir_all(parent)?;
    }

    let target_fmt = if options.format == OutputFormat::Gif {
        OutputFormat::Mkv
    } else {
        options.format.clone()
    };
    let (enc_name, backend) = resolve_encoder_name(
        ffmpeg_path,
        &target_fmt,
        &options.codec,
        &options.hw_accel,
    );
    let (pre_hw_args, v_enc_args, hw_vf_suffix) = build_encoder_args(
        &enc_name,
        &backend,
        &options.codec,
        &options.quality,
        None,
        None,
        false,
    );
    if let Some(suf) = hw_vf_suffix {
        vf_chain.push(suf);
    }

    let mut args = vec![
        "-y".to_string(),
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-progress".to_string(),
        "pipe:1".to_string(),
    ];
    args.extend(pre_hw_args);
    args.extend([
        "-ss".into(),
        format!("{range_start:.3}"),
        "-t".into(),
        format!("{export_dur:.3}"),
        "-i".into(),
        stitched.to_string_lossy().to_string(),
    ]);

    if let Some(bgm) = &project.bg_music {
        args.extend(["-i".into(), bgm.path.clone()]);
        let delay_ms = (bgm.start_offset.max(0.0) * 1000.0) as u64;
        let mut bgm_filter = format!(
            "[1:a]aresample=48000,adelay={delay_ms}|{delay_ms},volume={:.3}",
            bgm.volume.clamp(0.0, 2.0)
        );
        if bgm.fade_in > 0.05 {
            bgm_filter.push_str(&format!(",afade=t=in:st=0:d={:.2}", bgm.fade_in));
        }
        if bgm.fade_out > 0.05 && export_dur > bgm.fade_out {
            let st = (export_dur - bgm.fade_out).max(0.0);
            bgm_filter.push_str(&format!(",afade=t=out:st={st:.2}:d={:.2}", bgm.fade_out));
        }
        let main_af = af_parts.join(",");
        let filter_complex = format!(
            "[0:v]{}[vout];[0:a]{}[amain];{bgm_filter}[abgm];[amain][abgm]amix=inputs=2:duration=first:dropout_transition=0[aout]",
            vf_chain.join(","),
            main_af
        );
        args.extend([
            "-filter_complex".into(),
            filter_complex,
            "-map".into(),
            "[vout]".into(),
            "-map".into(),
            "[aout]".into(),
        ]);
    } else {
        args.extend([
            "-vf".into(),
            vf_chain.join(","),
            "-af".into(),
            af_parts.join(","),
            "-map".into(),
            "0:v:0".into(),
            "-map".into(),
            "0:a:0".into(),
        ]);
    }

    args.extend(v_enc_args);
    args.extend(build_audio_codec_args(&target_fmt, 192));
    args.extend(build_container_mux_args(&target_fmt));
    args.push(final_target.to_string_lossy().to_string());

    let mut child = Command::new(ffmpeg_path)
        .args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;

    if let Some(stdout) = child.stdout.take() {
        let reader = BufReader::new(stdout);
        for line in reader.lines().map_while(Result::ok) {
            if let Some(us_str) = line.strip_prefix("out_time_us=") {
                if let Ok(us) = us_str.trim().parse::<f64>() {
                    let secs = us / 1_000_000.0;
                    let pct = (45.0 + (secs / export_dur).clamp(0.0, 1.0) * 50.0).min(95.0);
                    on_progress(pct);
                }
            }
        }
    }

    let output = child.wait_with_output()?;
    if !output.status.success() {
        return Err(anyhow!(
            "Editor export failed: {}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }

    if options.format == OutputFormat::Gif {
        convert_to_gif(
            ffmpeg_path,
            &final_target.to_string_lossy(),
            &options.output_path,
            &GifOptions::default(),
        )?;
    }

    on_progress(100.0f64);
    probe_media(ffprobe_path, &options.output_path, None)
}

