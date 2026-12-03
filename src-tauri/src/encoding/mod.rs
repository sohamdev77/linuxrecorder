use crate::models::*;
use crate::system::{find_vaapi_render_node, probe_encoders};
use anyhow::{anyhow, Result};
use chrono::{DateTime, Local};
use serde_json::Value;
use std::fs;
use std::path::Path;
use std::process::Command;

pub fn parse_resolution(res: &str) -> Option<(u32, u32)> {
    if res == "native" || res.is_empty() {
        return None;
    }
    let (w, h) = res.split_once('x')?;
    let w = w.trim().parse::<u32>().ok()?;
    let h = h.trim().parse::<u32>().ok()?;
    if w >= 64 && h >= 64 {
        Some((w - (w % 2), h - (h % 2)))
    } else {
        None
    }
}

pub fn probe_media(ffprobe_path: &str, path: &str, thumbnail_path: Option<String>) -> Result<MediaMetadata> {
    let p = Path::new(path);
    if !p.exists() {
        return Err(anyhow!("Media file does not exist: {path}"));
    }

    let meta = fs::metadata(p)?;
    let size_bytes = meta.len();
    let created_at = meta
        .modified()
        .or_else(|_| meta.created())
        .map(|t| {
            let dt: DateTime<Local> = t.into();
            dt.format("%Y-%m-%d %H:%M:%S").to_string()
        })
        .unwrap_or_else(|_| "Unknown".to_string());

    let out = Command::new(ffprobe_path)
        .args([
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            path,
        ])
        .output()?;

    if !out.status.success() {
        return Err(anyhow!("ffprobe failed to inspect {path}"));
    }

    let json: Value = serde_json::from_slice(&out.stdout)?;
    let format = json.get("format");
    let duration_secs = format
        .and_then(|f| f.get("duration"))
        .and_then(|d| d.as_str())
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or(0.0);
    let format_name = format
        .and_then(|f| f.get("format_name"))
        .and_then(|n| n.as_str())
        .unwrap_or("unknown")
        .to_string();

    let mut width = 0u32;
    let mut height = 0u32;
    let mut fps = 0.0f64;
    let mut video_codec = String::new();
    let mut audio_streams = Vec::new();

    if let Some(streams) = json.get("streams").and_then(|s| s.as_array()) {
        for stream in streams {
            let codec_type = stream
                .get("codec_type")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if codec_type == "video" && video_codec.is_empty() {
                width = stream.get("width").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
                height = stream.get("height").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
                video_codec = stream
                    .get("codec_name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("unknown")
                    .to_string();
                if let Some(rate) = stream
                    .get("avg_frame_rate")
                    .or_else(|| stream.get("r_frame_rate"))
                    .and_then(|v| v.as_str())
                {
                    if let Some((num, den)) = rate.split_once('/') {
                        let n = num.parse::<f64>().unwrap_or(0.0);
                        let d = den.parse::<f64>().unwrap_or(1.0);
                        if d > 0.0 {
                            fps = (n / d * 100.0).round() / 100.0;
                        }
                    }
                }
            } else if codec_type == "audio" {
                let codec = stream
                    .get("codec_name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("unknown")
                    .to_string();
                let channels = stream.get("channels").and_then(|v| v.as_u64()).unwrap_or(2) as u32;
                let sample_rate = stream
                    .get("sample_rate")
                    .and_then(|v| v.as_str())
                    .and_then(|s| s.parse::<u32>().ok())
                    .unwrap_or(48000);
                let bitrate_kbps = stream
                    .get("bit_rate")
                    .and_then(|v| v.as_str())
                    .and_then(|s| s.parse::<u64>().ok())
                    .map(|b| (b / 1000) as u32);
                audio_streams.push(AudioStreamMeta {
                    index: audio_streams.len(),
                    codec,
                    channels,
                    sample_rate,
                    bitrate_kbps,
                });
            }
        }
    }

    let filename = p
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string());

    Ok(MediaMetadata {
        path: path.to_string(),
        filename,
        duration_secs,
        width,
        height,
        fps,
        video_codec,
        format_name,
        size_bytes,
        audio_streams,
        created_at,
        thumbnail_path,
    })
}

pub fn generate_thumbnail(ffmpeg_path: &str, video_path: &str, thumb_path: &str, at_secs: f64) -> Result<()> {
    if let Some(parent) = Path::new(thumb_path).parent() {
        fs::create_dir_all(parent)?;
    }
    let seek = format!("{:.2}", at_secs.max(0.0));
    let out = Command::new(ffmpeg_path)
        .args([
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-ss",
            &seek,
            "-i",
            video_path,
            "-frames:v",
            "1",
            "-vf",
            "scale=480:-1:flags=lanczos",
            "-q:v",
            "4",
            thumb_path,
        ])
        .output()?;
    if !out.status.success() {
        // Retry at t=0 in case video is shorter than seek
        let retry = Command::new(ffmpeg_path)
            .args([
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-i",
                video_path,
                "-frames:v",
                "1",
                "-vf",
                "scale=480:-1:flags=lanczos",
                "-q:v",
                "4",
                thumb_path,
            ])
            .output()?;
        if !retry.status.success() {
            return Err(anyhow!(
                "Thumbnail generation failed: {}",
                String::from_utf8_lossy(&retry.stderr)
            ));
        }
    }
    Ok(())
}

pub fn resolve_encoder_name(
    ffmpeg_path: &str,
    format: &OutputFormat,
    codec: &VideoCodec,
    hw: &HardwareAccel,
) -> (String, String) {
    let effective_codec = match format {
        OutputFormat::Webm => match codec {
            VideoCodec::Vp8 | VideoCodec::Vp9 | VideoCodec::Av1 => codec.clone(),
            _ => VideoCodec::Vp9,
        },
        OutputFormat::Avi => VideoCodec::H264,
        _ => codec.clone(),
    };

    let available = probe_encoders(ffmpeg_path);
    let is_verified = |name: &str| available.iter().any(|e| e.name == name && e.verified);

    let desired_backends: Vec<&str> = match hw {
        HardwareAccel::None => vec!["software"],
        HardwareAccel::Nvenc => vec!["nvenc", "software"],
        HardwareAccel::Vaapi => vec!["vaapi", "software"],
        HardwareAccel::Qsv => vec!["qsv", "software"],
        HardwareAccel::Auto => vec!["nvenc", "vaapi", "qsv", "software"],
    };

    for backend in desired_backends {
        let candidate = match (&effective_codec, backend) {
            (VideoCodec::H264, "nvenc") => "h264_nvenc",
            (VideoCodec::H264, "vaapi") => "h264_vaapi",
            (VideoCodec::H264, "qsv") => "h264_qsv",
            (VideoCodec::H264, _) => "libx264",

            (VideoCodec::H265, "nvenc") => "hevc_nvenc",
            (VideoCodec::H265, "vaapi") => "hevc_vaapi",
            (VideoCodec::H265, "qsv") => "hevc_qsv",
            (VideoCodec::H265, _) => "libx265",

            (VideoCodec::Av1, "nvenc") => "av1_nvenc",
            (VideoCodec::Av1, "vaapi") => "av1_vaapi",
            (VideoCodec::Av1, _) => {
                if is_verified("libsvtav1") {
                    "libsvtav1"
                } else {
                    "libaom-av1"
                }
            }

            (VideoCodec::Vp9, "vaapi") => "vp9_vaapi",
            (VideoCodec::Vp9, _) => "libvpx-vp9",

            (VideoCodec::Vp8, "vaapi") => "vp8_vaapi",
            (VideoCodec::Vp8, _) => "libvpx",
        };
        if is_verified(candidate) {
            return (candidate.to_string(), backend.to_string());
        }
    }

    match effective_codec {
        VideoCodec::Vp9 => ("libvpx-vp9".into(), "software".into()),
        VideoCodec::Vp8 => ("libvpx".into(), "software".into()),
        VideoCodec::H265 => ("libx265".into(), "software".into()),
        VideoCodec::Av1 => ("libsvtav1".into(), "software".into()),
        VideoCodec::H264 => ("libx264".into(), "software".into()),
    }
}

pub fn quality_crf(codec: &VideoCodec, quality: &QualityPreset, custom_crf: Option<u32>) -> u32 {
    if let Some(c) = custom_crf {
        return c;
    }
    match (codec, quality) {
        (VideoCodec::H264, QualityPreset::Lossless) => 14,
        (VideoCodec::H264, QualityPreset::High) => 18,
        (VideoCodec::H264, QualityPreset::Balanced) => 22,
        (VideoCodec::H264, QualityPreset::Compact) => 27,

        (VideoCodec::H265, QualityPreset::Lossless) => 16,
        (VideoCodec::H265, QualityPreset::High) => 20,
        (VideoCodec::H265, QualityPreset::Balanced) => 24,
        (VideoCodec::H265, QualityPreset::Compact) => 29,

        (VideoCodec::Av1, QualityPreset::Lossless) => 20,
        (VideoCodec::Av1, QualityPreset::High) => 26,
        (VideoCodec::Av1, QualityPreset::Balanced) => 32,
        (VideoCodec::Av1, QualityPreset::Compact) => 38,

        (VideoCodec::Vp9 | VideoCodec::Vp8, QualityPreset::Lossless) => 18,
        (VideoCodec::Vp9 | VideoCodec::Vp8, QualityPreset::High) => 24,
        (VideoCodec::Vp9 | VideoCodec::Vp8, QualityPreset::Balanced) => 31,
        (VideoCodec::Vp9 | VideoCodec::Vp8, QualityPreset::Compact) => 38,
    }
}

pub fn build_encoder_args(
    encoder: &str,
    backend: &str,
    codec: &VideoCodec,
    quality: &QualityPreset,
    crf: Option<u32>,
    bitrate_kbps: Option<u32>,
    realtime: bool,
) -> (Vec<String>, Vec<String>, Option<String>) {
    // Returns (pre_input_hw_args, post_filter_video_args, required_hw_vf_suffix)
    let mut pre_args = Vec::new();
    let mut enc_args = Vec::new();
    let mut vf_suffix = None;

    let q = quality_crf(codec, quality, crf);

    if backend == "vaapi" {
        if let Some(node) = find_vaapi_render_node() {
            pre_args.extend(["-vaapi_device".into(), node]);
            vf_suffix = Some("format=nv12,hwupload".to_string());
        }
    }

    enc_args.extend(["-c:v".into(), encoder.to_string()]);

    match encoder {
        "libx264" => {
            let preset = if realtime {
                match quality {
                    QualityPreset::Lossless => "veryfast",
                    QualityPreset::High => "veryfast",
                    QualityPreset::Balanced => "faster",
                    QualityPreset::Compact => "fast",
                }
            } else {
                "medium"
            };
            enc_args.extend(["-preset".into(), preset.into(), "-pix_fmt".into(), "yuv420p".into()]);
            if let Some(br) = bitrate_kbps.filter(|&b| b > 0) {
                enc_args.extend(["-b:v".into(), format!("{br}k")]);
            } else {
                enc_args.extend(["-crf".into(), q.to_string()]);
            }
        }
        "libx265" => {
            let preset = if realtime { "veryfast" } else { "medium" };
            enc_args.extend([
                "-preset".into(),
                preset.into(),
                "-pix_fmt".into(),
                "yuv420p".into(),
                "-tag:v".into(),
                "hvc1".into(),
            ]);
            if let Some(br) = bitrate_kbps.filter(|&b| b > 0) {
                enc_args.extend(["-b:v".into(), format!("{br}k")]);
            } else {
                enc_args.extend(["-crf".into(), q.to_string()]);
            }
        }
        "h264_nvenc" | "hevc_nvenc" | "av1_nvenc" => {
            let preset = if realtime { "p4" } else { "p5" };
            enc_args.extend(["-preset".into(), preset.into(), "-pix_fmt".into(), "yuv420p".into()]);
            if let Some(br) = bitrate_kbps.filter(|&b| b > 0) {
                enc_args.extend(["-rc".into(), "vbr".into(), "-b:v".into(), format!("{br}k")]);
            } else {
                enc_args.extend(["-cq".into(), q.to_string()]);
            }
        }
        "h264_vaapi" | "hevc_vaapi" | "av1_vaapi" | "vp9_vaapi" | "vp8_vaapi" => {
            if let Some(br) = bitrate_kbps.filter(|&b| b > 0) {
                enc_args.extend(["-b:v".into(), format!("{br}k")]);
            } else {
                enc_args.extend(["-qp".into(), q.to_string()]);
            }
        }
        "h264_qsv" | "hevc_qsv" => {
            enc_args.extend(["-pix_fmt".into(), "nv12".into()]);
            if let Some(br) = bitrate_kbps.filter(|&b| b > 0) {
                enc_args.extend(["-b:v".into(), format!("{br}k")]);
            } else {
                enc_args.extend(["-global_quality".into(), q.to_string()]);
            }
        }
        "libsvtav1" => {
            let preset = if realtime { "10" } else { "6" };
            enc_args.extend([
                "-preset".into(),
                preset.into(),
                "-crf".into(),
                q.to_string(),
                "-pix_fmt".into(),
                "yuv420p".into(),
            ]);
        }
        "libaom-av1" => {
            enc_args.extend([
                "-cpu-used".into(),
                if realtime { "8" } else { "4" }.into(),
                "-crf".into(),
                q.to_string(),
                "-pix_fmt".into(),
                "yuv420p".into(),
            ]);
        }
        "libvpx-vp9" => {
            enc_args.extend([
                "-deadline".into(),
                if realtime { "realtime" } else { "good" }.into(),
                "-cpu-used".into(),
                if realtime { "6" } else { "2" }.into(),
                "-crf".into(),
                q.to_string(),
                "-b:v".into(),
                bitrate_kbps
                    .filter(|&b| b > 0)
                    .map(|b| format!("{b}k"))
                    .unwrap_or_else(|| "0".to_string()),
                "-pix_fmt".into(),
                "yuv420p".into(),
            ]);
        }
        "libvpx" => {
            enc_args.extend([
                "-deadline".into(),
                if realtime { "realtime" } else { "good" }.into(),
                "-cpu-used".into(),
                if realtime { "6" } else { "2" }.into(),
                "-b:v".into(),
                format!("{}k", bitrate_kbps.unwrap_or(4000)),
                "-pix_fmt".into(),
                "yuv420p".into(),
            ]);
        }
        _ => {}
    }

    (pre_args, enc_args, vf_suffix)
}

pub fn build_audio_codec_args(format: &OutputFormat, bitrate_kbps: u32) -> Vec<String> {
    let br = format!("{}k", bitrate_kbps.clamp(64, 512));
    match format {
        OutputFormat::Webm => vec!["-c:a".into(), "libopus".into(), "-b:a".into(), br],
        OutputFormat::Avi => vec!["-c:a".into(), "libmp3lame".into(), "-b:a".into(), br],
        OutputFormat::Gif => vec!["-an".into()],
        OutputFormat::Mp4 | OutputFormat::Mkv | OutputFormat::Mov => {
            vec!["-c:a".into(), "aac".into(), "-b:a".into(), br]
        }
    }
}

pub fn build_container_mux_args(format: &OutputFormat) -> Vec<String> {
    match format {
        OutputFormat::Mp4 | OutputFormat::Mov => vec!["-movflags".into(), "+faststart".into()],
        _ => vec![],
    }
}

/// Convert an intermediate or source video into a high-quality palette-optimized animated GIF.
pub fn convert_to_gif(
    ffmpeg_path: &str,
    input_path: &str,
    output_path: &str,
    gif: &GifOptions,
) -> Result<()> {
    let fps = gif.fps.clamp(4, 30);
    let max_w = gif.max_width.clamp(160, 1920);
    let stats_mode = if gif.palette_quality == "full" {
        "full"
    } else {
        "diff"
    };

    let palette_path = format!("{output_path}.palette.png");
    let filter_base = format!("fps={fps},scale='min({max_w},iw)':-1:flags=lanczos");

    let pass1 = Command::new(ffmpeg_path)
        .args([
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            input_path,
            "-vf",
            &format!("{filter_base},palettegen=stats_mode={stats_mode}"),
            &palette_path,
        ])
        .output()?;

    if !pass1.status.success() {
        let _ = fs::remove_file(&palette_path);
        return Err(anyhow!(
            "GIF palette generation failed: {}",
            String::from_utf8_lossy(&pass1.stderr)
        ));
    }

    let pass2 = Command::new(ffmpeg_path)
        .args([
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            input_path,
            "-i",
            &palette_path,
            "-lavfi",
            &format!("{filter_base} [x]; [x][1:v] paletteuse=dither=bayer:bayer_scale=5"),
            output_path,
        ])
        .output()?;

    let _ = fs::remove_file(&palette_path);

    if !pass2.status.success() {
        return Err(anyhow!(
            "GIF encoding failed: {}",
            String::from_utf8_lossy(&pass2.stderr)
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_resolution_even() {
        assert_eq!(parse_resolution("native"), None);
        assert_eq!(parse_resolution("1920x1080"), Some((1920, 1080)));
        assert_eq!(parse_resolution("1281x721"), Some((1280, 720)));
    }

    #[test]
    fn test_format_audio_support() {
        assert!(OutputFormat::Mkv.supports_multiple_audio_tracks());
        assert!(OutputFormat::Mp4.supports_multiple_audio_tracks());
        assert!(!OutputFormat::Webm.supports_multiple_audio_tracks());
        assert!(!OutputFormat::Gif.supports_audio());
    }
}

