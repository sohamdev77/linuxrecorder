use linux_recorder_lib::audio::{list_audio_devices, verify_audio_source};
use linux_recorder_lib::capture::list_cameras;
use linux_recorder_lib::config::builtin_presets;
use linux_recorder_lib::editor::{
    ensure_preview_playable, export_editor_project_with_progress, extract_audio_track,
    extract_waveform,
};
use linux_recorder_lib::encoding::{
    build_audio_codec_args, build_encoder_args, convert_to_gif, generate_thumbnail, probe_media,
    resolve_encoder_name,
};
use linux_recorder_lib::library::{delete_file, list_recordings, rename_file};
use linux_recorder_lib::models::*;
use linux_recorder_lib::shortcuts::validate_shortcuts;
use linux_recorder_lib::system::collect_diagnostics;
use std::fs;
use std::process::Command;

fn temp_test_dir(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("linux_recorder_test_{name}_{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn generate_sample_video(path: &str, secs: f64, two_audio_tracks: bool) {
    let mut args = vec![
        "-y".to_string(),
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-f".to_string(),
        "lavfi".to_string(),
        "-i".to_string(),
        format!("testsrc=duration={secs}:size=640x360:rate=30"),
        "-f".to_string(),
        "lavfi".to_string(),
        "-i".to_string(),
        format!("sine=frequency=440:duration={secs}"),
    ];
    if two_audio_tracks {
        args.extend([
            "-f".into(),
            "lavfi".into(),
            "-i".into(),
            format!("sine=frequency=880:duration={secs}"),
            "-map".into(),
            "0:v".into(),
            "-map".into(),
            "1:a".into(),
            "-map".into(),
            "2:a".into(),
        ]);
    } else {
        args.extend(["-map".into(), "0:v".into(), "-map".into(), "1:a".into()]);
    }
    args.extend([
        "-c:v".into(),
        "libx264".into(),
        "-preset".into(),
        "ultrafast".into(),
        "-pix_fmt".into(),
        "yuv420p".into(),
        "-c:a".into(),
        "aac".into(),
        path.to_string(),
    ]);
    let out = Command::new("ffmpeg").args(&args).output().unwrap();
    assert!(
        out.status.success(),
        "ffmpeg sample generation failed: {}",
        String::from_utf8_lossy(&out.stderr)
    );
}

#[tokio::test]
async fn test_system_diagnostics_and_audio_discovery() {
    let dir = temp_test_dir("diag");
    let report = collect_diagnostics("ffmpeg", "ffprobe", &dir.to_string_lossy()).await;
    assert!(report.ffmpeg_installed, "FFmpeg should be installed");
    assert!(report.ffprobe_installed, "FFprobe should be installed");
    assert!(!report.distro.is_empty());
    assert!(!report.kernel.is_empty());
    assert!(report.encoders.iter().any(|e| e.name == "libx264" && e.verified));

    let devices = list_audio_devices("ffmpeg");
    // On systems with PipeWire/PulseAudio, verify default source works if any device exists
    if let Some(mic) = devices.iter().find(|d| d.kind == "microphone") {
        let res = verify_audio_source(Some(&mic.id));
        assert!(res.is_ok(), "Mic preflight failed: {:?}", res.err());
    }
    if let Some(mon) = devices.iter().find(|d| d.kind == "system_monitor") {
        let res = verify_audio_source(Some(&mon.id));
        assert!(res.is_ok(), "Monitor preflight failed: {:?}", res.err());
    }
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn test_formats_codecs_gif_and_multitrack() {
    let dir = temp_test_dir("formats");
    let src_mkv = dir.join("multi.mkv");
    generate_sample_video(&src_mkv.to_string_lossy(), 1.5, true);

    let meta = probe_media("ffprobe", &src_mkv.to_string_lossy(), None).unwrap();
    assert_eq!(meta.width, 640);
    assert_eq!(meta.height, 360);
    assert_eq!(meta.audio_streams.len(), 2, "MKV should preserve 2 separate audio tracks");

    // Thumbnail generation
    let thumb = dir.join("thumb.jpg");
    generate_thumbnail("ffmpeg", &src_mkv.to_string_lossy(), &thumb.to_string_lossy(), 0.5).unwrap();
    assert!(thumb.exists() && fs::metadata(&thumb).unwrap().len() > 500);

    // 2-pass palette GIF conversion
    let gif_out = dir.join("out.gif");
    convert_to_gif(
        "ffmpeg",
        &src_mkv.to_string_lossy(),
        &gif_out.to_string_lossy(),
        &GifOptions {
            fps: 10,
            max_width: 320,
            palette_quality: "diff".into(),
        },
    )
    .unwrap();
    let gif_meta = probe_media("ffprobe", &gif_out.to_string_lossy(), None).unwrap();
    assert_eq!(gif_meta.width, 320);

    // Verify MP4, WebM, MOV, AVI encoder argument pipelines actually run cleanly
    for (fmt, codec) in [
        (OutputFormat::Mp4, VideoCodec::H264),
        (OutputFormat::Webm, VideoCodec::Vp9),
        (OutputFormat::Mov, VideoCodec::H264),
        (OutputFormat::Avi, VideoCodec::H264),
    ] {
        let (enc, backend) = resolve_encoder_name("ffmpeg", &fmt, &codec, &HardwareAccel::None);
        let (_, v_args, _) = build_encoder_args(
            &enc,
            &backend,
            &codec,
            &QualityPreset::Balanced,
            None,
            None,
            true,
        );
        let a_args = build_audio_codec_args(&fmt, 128);
        let out_file = dir.join(format!("test.{}", fmt.extension()));
        let mut args = vec![
            "-y".into(),
            "-hide_banner".into(),
            "-loglevel".into(),
            "error".into(),
            "-i".into(),
            src_mkv.to_string_lossy().to_string(),
            "-map".into(),
            "0:v:0".into(),
            "-map".into(),
            "0:a:0".into(),
        ];
        args.extend(v_args);
        args.extend(a_args);
        args.push(out_file.to_string_lossy().to_string());
        let out = Command::new("ffmpeg").args(&args).output().unwrap();
        assert!(
            out.status.success(),
            "Format {:?} encode failed: {}",
            fmt,
            String::from_utf8_lossy(&out.stderr)
        );
        let m = probe_media("ffprobe", &out_file.to_string_lossy(), None).unwrap();
        assert_eq!(m.width, 640);
        assert_eq!(m.audio_streams.len(), 1);
    }

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn test_editor_waveform_proxy_extract_and_library() {
    let dir = temp_test_dir("editor");
    let rec = dir.join("clip1.mkv");
    generate_sample_video(&rec.to_string_lossy(), 2.0, false);

    // Waveform extraction
    let peaks = extract_waveform("ffmpeg", &rec.to_string_lossy(), 64).unwrap();
    assert_eq!(peaks.len(), 64);
    assert!(peaks.iter().any(|&p| p > 0.1), "Waveform should contain real sine peaks");

    // MKV -> MP4 preview proxy
    let proxy = ensure_preview_playable("ffmpeg", &rec.to_string_lossy()).unwrap();
    assert!(proxy.ends_with(".mp4"));
    assert!(std::path::Path::new(&proxy).exists());

    // Audio extraction
    let mp3 = dir.join("extracted.mp3");
    extract_audio_track("ffmpeg", &rec.to_string_lossy(), &mp3.to_string_lossy(), "mp3").unwrap();
    assert!(mp3.exists() && fs::metadata(&mp3).unwrap().len() > 1000);

    // Library scan, rename, delete
    let listed = list_recordings(&dir.to_string_lossy(), "ffmpeg", "ffprobe");
    assert_eq!(listed.len(), 1);
    let renamed = rename_file(&rec.to_string_lossy(), "renamed_clip").unwrap();
    assert!(renamed.ends_with("renamed_clip.mkv"));
    delete_file(&renamed).unwrap();
    assert!(!std::path::Path::new(&renamed).exists());

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn test_full_editor_pipeline_merge_trim_speed_crop_overlays_bgm() {
    let dir = temp_test_dir("full_editor");
    let c1 = dir.join("c1.mp4");
    let c2 = dir.join("c2.mp4");
    let bgm = dir.join("bgm.wav");
    generate_sample_video(&c1.to_string_lossy(), 1.5, false);
    generate_sample_video(&c2.to_string_lossy(), 1.5, false);

    let bgm_out = Command::new("ffmpeg")
        .args([
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=220:duration=2.0",
            &bgm.to_string_lossy(),
        ])
        .output()
        .unwrap();
    assert!(bgm_out.status.success());

    let out_mp4 = dir.join("edited_final.mp4");
    let project = EditorProject {
        clips: vec![
            TimelineClip {
                id: "1".into(),
                source_path: c1.to_string_lossy().to_string(),
                label: "c1".into(),
                trim_start: 0.2,
                trim_end: 1.2,
                source_duration: 1.5,
                speed: 1.5,
                volume: 1.0,
                muted: false,
            },
            TimelineClip {
                id: "2".into(),
                source_path: c2.to_string_lossy().to_string(),
                label: "c2".into(),
                trim_start: 0.0,
                trim_end: 1.0,
                source_duration: 1.5,
                speed: 1.0,
                volume: 0.8,
                muted: false,
            },
        ],
        crop: Some(CropFilter {
            enabled: true,
            x: 20,
            y: 20,
            width: 560,
            height: 320,
        }),
        resize_width: Some(640),
        resize_height: Some(360),
        rotation: 90,
        video_fade_in: 0.2,
        video_fade_out: 0.2,
        audio_fade_in: 0.2,
        audio_fade_out: 0.2,
        master_volume: 1.0,
        master_muted: false,
        text_overlays: vec![TextOverlay {
            id: "t1".into(),
            text: "Demo Overlay".into(),
            x_pct: 10.0,
            y_pct: 10.0,
            font_size: 28,
            color: "#ffffff".into(),
            bg_color: Some("#000000".into()),
            start_time: 0.0,
            end_time: 1.2,
        }],
        shape_overlays: vec![ShapeOverlay {
            id: "s1".into(),
            kind: "outline".into(),
            x_pct: 20.0,
            y_pct: 20.0,
            w_pct: 30.0,
            h_pct: 30.0,
            color: "#22d3ee".into(),
            thickness: 3,
            start_time: 0.0,
            end_time: 1.0,
        }],
        bg_music: Some(BackgroundMusicTrack {
            path: bgm.to_string_lossy().to_string(),
            label: "bgm.wav".into(),
            volume: 0.3,
            start_offset: 0.0,
            fade_in: 0.2,
            fade_out: 0.2,
        }),
        export_range_start: None,
        export_range_end: None,
    };

    let meta = export_editor_project_with_progress(
        "ffmpeg",
        "ffprobe",
        &project,
        &EditorExportOptions {
            output_path: out_mp4.to_string_lossy().to_string(),
            format: OutputFormat::Mp4,
            codec: VideoCodec::H264,
            quality: QualityPreset::Balanced,
            fps: Some(30),
            hw_accel: HardwareAccel::None,
        },
        |_| {},
    )
    .unwrap();

    assert!(out_mp4.exists());
    assert_eq!(meta.width, 640);
    assert_eq!(meta.height, 360);
    assert!(meta.duration_secs > 1.2);
    assert_eq!(meta.audio_streams.len(), 1);

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn test_builtin_presets_complete() {
    let presets = builtin_presets();
    let names: Vec<&str> = presets.iter().map(|p| p.name.as_str()).collect();
    for expected in [
        "Developer Tutorial",
        "YouTube Recording",
        "Online Course",
        "Presentation",
        "Gaming",
        "Browser Tutorial",
        "Quick GIF",
        "High Quality",
        "Low File Size",
    ] {
        assert!(names.contains(&expected), "Missing preset: {expected}");
    }
}

#[test]
fn test_shortcut_validation_and_camera_enumeration() {
    // Valid defaults
    let mut sc = ShortcutSettings::default();
    assert!(validate_shortcuts(&sc).is_ok());

    // Duplicate conflict detection
    sc.stop_recording = sc.pause_resume.clone();
    assert!(validate_shortcuts(&sc).is_err());

    // Invalid shortcut detection
    sc.stop_recording = "NotARealKey+++".to_string();
    assert!(validate_shortcuts(&sc).is_err());

    // Camera discovery runs cleanly without panicking
    let cams = list_cameras("ffmpeg");
    for c in &cams {
        assert!(c.path.starts_with("/dev/video"));
    }
}

