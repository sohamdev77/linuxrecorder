use crate::models::{AudioDeviceInfo, AudioLevelEvent};
use anyhow::{anyhow, Result};
use serde_json::Value;
use std::collections::HashSet;
use std::ffi::{CStr, CString};
use std::os::raw::{c_char, c_int, c_void};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};

// --- Minimal safe FFI bindings to libpulse-simple (/usr/include/pulse/simple.h) ---
#[repr(C)]
struct PaSampleSpec {
    format: c_int,
    rate: u32,
    channels: u8,
}

#[repr(C)]
struct PaBufferAttr {
    maxlength: u32,
    tlength: u32,
    prebuf: u32,
    minreq: u32,
    fragsize: u32,
}

const PA_STREAM_PLAYBACK: c_int = 1;
const PA_STREAM_RECORD: c_int = 2;
const PA_SAMPLE_FLOAT32LE: c_int = 5;

extern "C" {
    fn pa_simple_new(
        server: *const c_char,
        name: *const c_char,
        dir: c_int,
        dev: *const c_char,
        stream_name: *const c_char,
        ss: *const PaSampleSpec,
        map: *const c_void,
        attr: *const PaBufferAttr,
        error: *mut c_int,
    ) -> *mut c_void;
    fn pa_simple_read(
        s: *mut c_void,
        data: *mut c_void,
        bytes: usize,
        error: *mut c_int,
    ) -> c_int;
    fn pa_simple_write(
        s: *mut c_void,
        data: *const c_void,
        bytes: usize,
        error: *mut c_int,
    ) -> c_int;
    fn pa_simple_drain(s: *mut c_void, error: *mut c_int) -> c_int;
    fn pa_simple_free(s: *mut c_void);
    fn pa_strerror(error: c_int) -> *const c_char;
}

fn pulse_err_string(err: c_int) -> String {
    unsafe {
        let ptr = pa_strerror(err);
        if ptr.is_null() {
            format!("PulseAudio error code {err}")
        } else {
            CStr::from_ptr(ptr).to_string_lossy().to_string()
        }
    }
}

struct PaSimpleGuard(*mut c_void);
unsafe impl Send for PaSimpleGuard {}
impl Drop for PaSimpleGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                pa_simple_free(self.0);
            }
        }
    }
}

fn get_default_pulse_source(ffmpeg_path: &str) -> (Option<String>, Option<String>) {
    let mut default_source = None;
    let mut default_sink = None;

    if let Ok(out) = Command::new("wpctl").args(["inspect", "@DEFAULT_AUDIO_SOURCE@"]).output() {
        if out.status.success() {
            let txt = String::from_utf8_lossy(&out.stdout);
            for line in txt.lines() {
                if let Some(rest) = line.trim().strip_prefix("node.name =") {
                    default_source = Some(rest.trim().trim_matches('"').to_string());
                }
            }
        }
    }

    if let Ok(out) = Command::new("wpctl").args(["inspect", "@DEFAULT_AUDIO_SINK@"]).output() {
        if out.status.success() {
            let txt = String::from_utf8_lossy(&out.stdout);
            for line in txt.lines() {
                if let Some(rest) = line.trim().strip_prefix("node.name =") {
                    default_sink = Some(format!("{}.monitor", rest.trim().trim_matches('"')));
                }
            }
        }
    }

    if default_source.is_none() {
        if let Ok(out) = Command::new(ffmpeg_path)
            .args(["-hide_banner", "-sources", "pulse"])
            .output()
        {
            let txt = String::from_utf8_lossy(&out.stdout);
            for line in txt.lines() {
                let t = line.trim();
                if let Some(rest) = t.strip_prefix('*') {
                    if let Some(id) = rest.split_whitespace().next() {
                        default_source = Some(id.to_string());
                    }
                }
            }
        }
    }

    (default_source, default_sink)
}

pub fn list_audio_devices(ffmpeg_path: &str) -> Vec<AudioDeviceInfo> {
    let (default_mic, default_mon) = get_default_pulse_source(ffmpeg_path);
    let mut devices = Vec::new();
    let mut seen = HashSet::new();

    // 1. Query PipeWire native graph via pw-dump
    if let Ok(out) = Command::new("pw-dump").output() {
        if out.status.success() {
            if let Ok(Value::Array(nodes)) = serde_json::from_slice::<Value>(&out.stdout) {
                for node in nodes {
                    if node.get("type").and_then(|v| v.as_str()) != Some("PipeWire:Interface:Node")
                    {
                        continue;
                    }
                    let Some(props) = node.get("info").and_then(|i| i.get("props")) else {
                        continue;
                    };
                    let Some(media_class) = props.get("media.class").and_then(|v| v.as_str()) else {
                        continue;
                    };
                    let Some(node_name) = props.get("node.name").and_then(|v| v.as_str()) else {
                        continue;
                    };
                    let desc = props
                        .get("node.description")
                        .or_else(|| props.get("node.nick"))
                        .and_then(|v| v.as_str())
                        .unwrap_or(node_name)
                        .to_string();

                    let sample_rate = props
                        .get("audio.rate")
                        .and_then(|v| v.as_u64())
                        .map(|r| r as u32);
                    let channels = props
                        .get("audio.channels")
                        .and_then(|v| v.as_u64())
                        .map(|c| c as u32);

                    if media_class == "Audio/Source" || media_class == "Audio/Source/Virtual" {
                        if seen.insert(node_name.to_string()) {
                            devices.push(AudioDeviceInfo {
                                id: node_name.to_string(),
                                name: node_name.to_string(),
                                description: desc,
                                kind: "microphone".to_string(),
                                is_default: default_mic.as_deref() == Some(node_name),
                                sample_rate,
                                channels,
                            });
                        }
                    } else if media_class == "Audio/Sink" {
                        let monitor_id = format!("{node_name}.monitor");
                        if seen.insert(monitor_id.clone()) {
                            devices.push(AudioDeviceInfo {
                                id: monitor_id.clone(),
                                name: monitor_id.clone(),
                                description: format!("Monitor of {desc}"),
                                kind: "system_monitor".to_string(),
                                is_default: default_mon.as_deref() == Some(&monitor_id),
                                sample_rate,
                                channels,
                            });
                        }
                    }
                }
            }
        }
    }

    // 2. Fallback / supplement via ffmpeg -sources pulse
    if let Ok(out) = Command::new(ffmpeg_path)
        .args(["-hide_banner", "-sources", "pulse"])
        .output()
    {
        let txt = String::from_utf8_lossy(&out.stdout);
        for line in txt.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty()
                || trimmed.starts_with("Auto-detected")
                || trimmed.starts_with("Cannot")
            {
                continue;
            }
            let is_def = trimmed.starts_with('*');
            let clean = trimmed.trim_start_matches('*').trim();
            if let Some((id_part, rest)) = clean.split_once('[') {
                let id = id_part.trim().to_string();
                let desc = rest
                    .split(']')
                    .next()
                    .unwrap_or(&id)
                    .trim()
                    .to_string();
                if seen.insert(id.clone()) {
                    let kind = if id.ends_with(".monitor") {
                        "system_monitor"
                    } else {
                        "microphone"
                    };
                    devices.push(AudioDeviceInfo {
                        id: id.clone(),
                        name: id,
                        description: desc,
                        kind: kind.to_string(),
                        is_default: is_def,
                        sample_rate: Some(48000),
                        channels: Some(2),
                    });
                }
            }
        }
    }

    devices
}

/// Pre-flight verify that a PulseAudio/PipeWire audio source actually opens and yields samples.
pub fn verify_audio_source(device: Option<&str>) -> Result<()> {
    let app_name = CString::new("LinuxRecorderPreflight")?;
    let stream_name = CString::new("SourceCheck")?;
    let dev_cstr = match device {
        Some(d) if !d.is_empty() && d != "default" => Some(CString::new(d)?),
        _ => None,
    };

    let ss = PaSampleSpec {
        format: PA_SAMPLE_FLOAT32LE,
        rate: 48000,
        channels: 1,
    };
    let attr = PaBufferAttr {
        maxlength: u32::MAX,
        tlength: u32::MAX,
        prebuf: u32::MAX,
        minreq: u32::MAX,
        fragsize: 1024 * 4,
    };

    let mut err: c_int = 0;
    let ptr = unsafe {
        pa_simple_new(
            std::ptr::null(),
            app_name.as_ptr(),
            PA_STREAM_RECORD,
            dev_cstr
                .as_ref()
                .map(|c| c.as_ptr())
                .unwrap_or(std::ptr::null()),
            stream_name.as_ptr(),
            &ss,
            std::ptr::null(),
            &attr,
            &mut err,
        )
    };

    if ptr.is_null() {
        return Err(anyhow!(
            "Cannot access audio source '{}': {}",
            device.unwrap_or("default"),
            pulse_err_string(err)
        ));
    }

    let _guard = PaSimpleGuard(ptr);
    let mut buf = [0f32; 256];
    let rc = unsafe {
        pa_simple_read(
            ptr,
            buf.as_mut_ptr() as *mut c_void,
            std::mem::size_of_val(&buf),
            &mut err,
        )
    };
    if rc < 0 {
        return Err(anyhow!(
            "Audio source '{}' failed to read samples: {}",
            device.unwrap_or("default"),
            pulse_err_string(err)
        ));
    }
    Ok(())
}

pub struct AudioMonitorHandle {
    pub stop_flag: Arc<AtomicBool>,
    pub gain_bits: Arc<std::sync::atomic::AtomicU32>,
}

impl AudioMonitorHandle {
    pub fn set_gain(&self, gain: f32) {
        self.gain_bits
            .store(gain.clamp(0.0, 4.0).to_bits(), Ordering::Relaxed);
    }

    pub fn stop(&self) {
        self.stop_flag.store(true, Ordering::Relaxed);
    }
}

pub fn start_live_meter(
    app: AppHandle,
    device: Option<String>,
    initial_gain: f32,
) -> Result<AudioMonitorHandle> {
    let stop_flag = Arc::new(AtomicBool::new(false));
    let gain_bits = Arc::new(std::sync::atomic::AtomicU32::new(
        initial_gain.clamp(0.0, 4.0).to_bits(),
    ));

    let stop_clone = stop_flag.clone();
    let gain_clone = gain_bits.clone();

    std::thread::spawn(move || {
        let Ok(app_name) = CString::new("LinuxRecorderMeter") else {
            return;
        };
        let Ok(stream_name) = CString::new("MicLevelMeter") else {
            return;
        };
        let dev_cstr = device
            .as_deref()
            .filter(|d| !d.is_empty() && *d != "default")
            .and_then(|d| CString::new(d).ok());

        let ss = PaSampleSpec {
            format: PA_SAMPLE_FLOAT32LE,
            rate: 48000,
            channels: 1,
        };
        let attr = PaBufferAttr {
            maxlength: u32::MAX,
            tlength: u32::MAX,
            prebuf: u32::MAX,
            minreq: u32::MAX,
            fragsize: 1920 * 4, // ~40ms at 48kHz
        };

        let mut err: c_int = 0;
        let ptr = unsafe {
            pa_simple_new(
                std::ptr::null(),
                app_name.as_ptr(),
                PA_STREAM_RECORD,
                dev_cstr
                    .as_ref()
                    .map(|c| c.as_ptr())
                    .unwrap_or(std::ptr::null()),
                stream_name.as_ptr(),
                &ss,
                std::ptr::null(),
                &attr,
                &mut err,
            )
        };

        if ptr.is_null() {
            let _ = app.emit(
                "audio-meter-error",
                format!(
                    "Failed to open audio device '{}': {}",
                    device.as_deref().unwrap_or("default"),
                    pulse_err_string(err)
                ),
            );
            return;
        }

        let _guard = PaSimpleGuard(ptr);
        let mut buf = [0f32; 1920];

        while !stop_clone.load(Ordering::Relaxed) {
            let rc = unsafe {
                pa_simple_read(
                    ptr,
                    buf.as_mut_ptr() as *mut c_void,
                    std::mem::size_of_val(&buf),
                    &mut err,
                )
            };
            if rc < 0 {
                let _ = app.emit("audio-meter-error", pulse_err_string(err));
                break;
            }

            let gain = f32::from_bits(gain_clone.load(Ordering::Relaxed));
            let mut sum_sq = 0.0f64;
            let mut peak = 0.0f32;
            for &sample in &buf {
                let s = (sample * gain).abs();
                if s > peak {
                    peak = s;
                }
                sum_sq += (s as f64) * (s as f64);
            }
            let rms = (sum_sq / buf.len() as f64).sqrt() as f32;
            let rms_db = if rms > 1e-6 {
                20.0 * rms.log10()
            } else {
                -60.0
            };
            let peak_db = if peak > 1e-6 {
                20.0 * peak.log10()
            } else {
                -60.0
            };
            let normalized = ((rms_db + 60.0) / 60.0).clamp(0.0, 1.0);
            let clipping = peak >= 0.99;

            let _ = app.emit(
                "audio-level",
                AudioLevelEvent {
                    rms_db,
                    peak_db,
                    normalized,
                    clipping,
                },
            );
        }
    });

    Ok(AudioMonitorHandle {
        stop_flag,
        gain_bits,
    })
}

/// Record a 2.5-second microphone sample via libpulse-simple, apply gain, and play it back.
/// Returns measured peak dBFS so the UI can verify real microphone signal.
pub fn run_microphone_test(device: Option<String>, gain: f32) -> Result<AudioLevelEvent> {
    let app_name = CString::new("LinuxRecorderTest")?;
    let rec_name = CString::new("MicTestRecord")?;
    let play_name = CString::new("MicTestPlayback")?;
    let dev_cstr = device
        .as_deref()
        .filter(|d| !d.is_empty() && *d != "default")
        .map(CString::new)
        .transpose()?;

    let ss = PaSampleSpec {
        format: PA_SAMPLE_FLOAT32LE,
        rate: 48000,
        channels: 1,
    };

    let mut err: c_int = 0;
    let rec_ptr = unsafe {
        pa_simple_new(
            std::ptr::null(),
            app_name.as_ptr(),
            PA_STREAM_RECORD,
            dev_cstr
                .as_ref()
                .map(|c| c.as_ptr())
                .unwrap_or(std::ptr::null()),
            rec_name.as_ptr(),
            &ss,
            std::ptr::null(),
            std::ptr::null(),
            &mut err,
        )
    };
    if rec_ptr.is_null() {
        return Err(anyhow!(
            "Microphone test failed to open '{}': {}",
            device.as_deref().unwrap_or("default"),
            pulse_err_string(err)
        ));
    }

    let total_samples = 48000 * 2; // 2 seconds
    let mut buffer = vec![0f32; total_samples];
    {
        let _guard = PaSimpleGuard(rec_ptr);
        let rc = unsafe {
            pa_simple_read(
                rec_ptr,
                buffer.as_mut_ptr() as *mut c_void,
                buffer.len() * std::mem::size_of::<f32>(),
                &mut err,
            )
        };
        if rc < 0 {
            return Err(anyhow!(
                "Microphone test failed during capture: {}",
                pulse_err_string(err)
            ));
        }
    }

    let mut sum_sq = 0.0f64;
    let mut peak = 0.0f32;
    let g = gain.clamp(0.0, 4.0);
    for s in &mut buffer {
        *s = (*s * g).clamp(-1.0, 1.0);
        let a = s.abs();
        if a > peak {
            peak = a;
        }
        sum_sq += (a as f64) * (a as f64);
    }

    let rms = (sum_sq / buffer.len() as f64).sqrt() as f32;
    let rms_db = if rms > 1e-6 {
        20.0 * rms.log10()
    } else {
        -60.0
    };
    let peak_db = if peak > 1e-6 {
        20.0 * peak.log10()
    } else {
        -60.0
    };

    // Playback recorded sample
    let play_ptr = unsafe {
        pa_simple_new(
            std::ptr::null(),
            app_name.as_ptr(),
            PA_STREAM_PLAYBACK,
            std::ptr::null(),
            play_name.as_ptr(),
            &ss,
            std::ptr::null(),
            std::ptr::null(),
            &mut err,
        )
    };
    if !play_ptr.is_null() {
        let _guard = PaSimpleGuard(play_ptr);
        unsafe {
            let _ = pa_simple_write(
                play_ptr,
                buffer.as_ptr() as *const c_void,
                buffer.len() * std::mem::size_of::<f32>(),
                &mut err,
            );
            let _ = pa_simple_drain(play_ptr, &mut err);
        }
    }

    Ok(AudioLevelEvent {
        rms_db,
        peak_db,
        normalized: ((rms_db + 60.0) / 60.0).clamp(0.0, 1.0),
        clipping: peak >= 0.99,
    })
}

