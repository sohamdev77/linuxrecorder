use crate::config::cache_dir;
use crate::encoding::{generate_thumbnail, probe_media};
use crate::models::{MediaMetadata, ScreenshotEntry};
use anyhow::{anyhow, Result};
use chrono::{DateTime, Local};
use std::fs;
use std::path::Path;
use std::process::Command;

const VIDEO_EXTS: &[&str] = &["mp4", "mkv", "webm", "mov", "avi", "gif"];
const IMAGE_EXTS: &[&str] = &["png", "jpg", "jpeg", "webp"];

pub fn list_recordings(dir: &str, ffmpeg_path: &str, ffprobe_path: &str) -> Vec<MediaMetadata> {
    let path = Path::new(dir);
    if !path.exists() {
        let _ = fs::create_dir_all(path);
        return Vec::new();
    }

    let thumb_dir = cache_dir().join("thumbs");
    let _ = fs::create_dir_all(&thumb_dir);

    let mut items = Vec::new();
    let Ok(entries) = fs::read_dir(path) else {
        return items;
    };

    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_lowercase())
            .unwrap_or_default();
        if !VIDEO_EXTS.contains(&ext.as_str()) {
            continue;
        }
        let path_str = p.to_string_lossy().to_string();
        let stem = p
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "rec".to_string());
        let thumb_path = thumb_dir.join(format!("{stem}.jpg"));
        let thumb_str = thumb_path.to_string_lossy().to_string();

        if !thumb_path.exists() {
            let _ = generate_thumbnail(ffmpeg_path, &path_str, &thumb_str, 0.5);
        }

        let thumb_opt = if thumb_path.exists() {
            Some(thumb_str)
        } else {
            None
        };

        if let Ok(meta) = probe_media(ffprobe_path, &path_str, thumb_opt) {
            items.push(meta);
        }
    }

    items.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    items
}

pub fn list_screenshots(dir: &str, ffprobe_path: &str) -> Vec<ScreenshotEntry> {
    let path = Path::new(dir);
    if !path.exists() {
        let _ = fs::create_dir_all(path);
        return Vec::new();
    }

    let mut items = Vec::new();
    let Ok(entries) = fs::read_dir(path) else {
        return items;
    };

    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let fname = p
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        if fname.starts_with('.') {
            continue;
        }
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_lowercase())
            .unwrap_or_default();
        if !IMAGE_EXTS.contains(&ext.as_str()) {
            continue;
        }

        let Ok(meta) = fs::metadata(&p) else {
            continue;
        };
        let created_at = meta
            .modified()
            .or_else(|_| meta.created())
            .map(|t| {
                let dt: DateTime<Local> = t.into();
                dt.format("%Y-%m-%d %H:%M:%S").to_string()
            })
            .unwrap_or_default();
        let path_str = p.to_string_lossy().to_string();
        let (width, height) = probe_media(ffprobe_path, &path_str, None)
            .map(|m| (m.width, m.height))
            .unwrap_or((0, 0));

        items.push(ScreenshotEntry {
            path: path_str,
            filename: fname,
            format: ext,
            width,
            height,
            size_bytes: meta.len(),
            created_at,
        });
    }

    items.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    items
}

pub fn rename_file(old_path: &str, new_name: &str) -> Result<String> {
    let old = Path::new(old_path);
    if !old.exists() {
        return Err(anyhow!("File not found: {old_path}"));
    }
    let clean_name = new_name.trim().replace('/', "_");
    if clean_name.is_empty() {
        return Err(anyhow!("New filename cannot be empty"));
    }
    let ext = old.extension().and_then(|e| e.to_str()).unwrap_or("");
    let final_name = if !ext.is_empty() && !clean_name.ends_with(&format!(".{ext}")) {
        format!("{clean_name}.{ext}")
    } else {
        clean_name
    };
    let parent = old
        .parent()
        .ok_or_else(|| anyhow!("Invalid parent directory"))?;
    let new_path = parent.join(final_name);
    fs::rename(old, &new_path)?;
    Ok(new_path.to_string_lossy().to_string())
}

pub fn delete_file(path: &str) -> Result<()> {
    let p = Path::new(path);
    if !p.exists() {
        return Err(anyhow!("File not found: {path}"));
    }
    fs::remove_file(p)?;
    Ok(())
}

pub fn open_in_file_manager(path: &str) -> Result<()> {
    let p = Path::new(path);
    let target = if p.is_file() {
        p.parent().unwrap_or(p)
    } else {
        p
    };
    Command::new("xdg-open").arg(target).spawn()?;
    Ok(())
}

