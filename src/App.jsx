import { useState, useRef, useCallback, useEffect } from 'react';
import { formatTime, formatBytes, formatBitrate } from './utils';

const FRAME_EPS = 0.05;

export default function App() {
  const [video, setVideo] = useState(null);
  const [videoUrl, setVideoUrl] = useState(null);
  const [startTime, setStartTime] = useState(0);
  const [endTime, setEndTime] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [status, setStatus] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [previewProgress, setPreviewProgress] = useState(0);

  const videoRef = useRef(null);
  const timelineRef = useRef(null);
  const dragTarget = useRef(null);
  const isPlayingRef = useRef(false);
  const startTimeRef = useRef(0);
  const endTimeRef = useRef(0);

  useEffect(() => { startTimeRef.current = startTime; }, [startTime]);
  useEffect(() => { endTimeRef.current = endTime; }, [endTime]);
  useEffect(() => { isPlayingRef.current = isPlaying; }, [isPlaying]);

  const loadVideo = useCallback(async (filePath) => {
    setStatus(null);
    setPreviewProgress(0);

    if (filePath) {
      if (videoRef.current) videoRef.current.pause();
      setVideo(null);
      setVideoUrl(null);
      setIsPlaying(false);
      setIsLoadingPreview(true);
    }

    const unsub = window.api.onPreviewProgress(setPreviewProgress);

    setIsLoadingPreview(true);
    const info = await window.api.openVideo(filePath || undefined);
    unsub();

    if (!info) {
      setIsLoadingPreview(false);
      return;
    }
    if (info.error) {
      setIsLoadingPreview(false);
      setStatus({ type: 'error', message: info.error });
      return;
    }

    if (videoRef.current) videoRef.current.pause();
    setIsPlaying(false);
    setVideo(info);
    setVideoUrl(info.mediaUrl);
    setStartTime(0);
    setEndTime(info.duration || 0);
    setCurrentTime(0);
    setIsLoadingPreview(false);

    if (info.isPreview) {
      setStatus({
        type: 'success',
        message: 'Preview generated for playback. Export still uses the original file — zero quality loss.',
      });
    }
  }, []);

  const handleOpen = () => loadVideo(null);

  const handleDrop = useCallback((e) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file?.path) loadVideo(file.path);
  }, [loadVideo]);

  const handleExport = async () => {
    if (!video || isExporting) return;

    const ext = video.extension || '.mp4';
    const baseName = video.name.replace(/\.[^.]+$/, '');
    const outputPath = await window.api.saveFile({
      defaultName: `${baseName}_trimmed${ext}`,
      extension: ext,
    });
    if (!outputPath) return;

    setIsExporting(true);
    setExportProgress(0);
    setStatus(null);

    const unsub = window.api.onTrimProgress(setExportProgress);

    try {
      await window.api.trim({
        inputPath: video.path,
        outputPath,
        startSec: startTime,
        endSec: endTime,
      });
      setStatus({ type: 'success', message: `Saved to ${outputPath}` });
    } catch (err) {
      setStatus({ type: 'error', message: err.message });
    } finally {
      unsub();
      setIsExporting(false);
      setExportProgress(0);
    }
  };

  const togglePlay = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;

    if (!el.paused) {
      el.pause();
      return;
    }

    const start = startTimeRef.current;
    const end = endTimeRef.current;
    if (el.currentTime < start - FRAME_EPS || el.currentTime >= end - FRAME_EPS) {
      el.currentTime = start;
    }

    el.play().catch(() => {
      setStatus({ type: 'error', message: 'Playback failed. Try scrubbing the timeline first.' });
    });
  }, []);

  const seekTo = (time) => {
    const clamped = Math.max(startTime, Math.min(endTime, time));
    if (videoRef.current) videoRef.current.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const getTimeFromEvent = (e) => {
    const rect = timelineRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    return ratio * video.duration;
  };

  const onTimelineMouseDown = (e, target) => {
    if (!video) return;
    dragTarget.current = target;
    const time = getTimeFromEvent(e);

    if (target === 'start') setStartTime(Math.min(time, endTime - 0.1));
    else if (target === 'end') setEndTime(Math.max(time, startTime + 0.1));
    else seekTo(time);

    const onMove = (ev) => {
      const t = getTimeFromEvent(ev);
      if (dragTarget.current === 'start') setStartTime(Math.min(t, endTime - 0.1));
      else if (dragTarget.current === 'end') setEndTime(Math.max(t, startTime + 0.1));
      else seekTo(t);
    };

    const onUp = () => {
      dragTarget.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  useEffect(() => {
    if (videoRef.current && videoUrl) {
      videoRef.current.load();
    }
  }, [videoUrl]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    const onTimeUpdate = () => {
      setCurrentTime(el.currentTime);
      if (!isPlayingRef.current) return;

      const start = startTimeRef.current;
      const end = endTimeRef.current;
      if (el.currentTime >= end - FRAME_EPS) {
        el.currentTime = start;
      }
    };

    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);

    el.addEventListener('timeupdate', onTimeUpdate);
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    return () => {
      el.removeEventListener('timeupdate', onTimeUpdate);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
    };
  }, [videoUrl]);

  useEffect(() => {
    const onKey = (e) => {
      if (!video) return;
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
      if (e.code === 'ArrowLeft') seekTo(currentTime - (e.shiftKey ? 1 : 0.04));
      if (e.code === 'ArrowRight') seekTo(currentTime + (e.shiftKey ? 1 : 0.04));
      if (e.code === 'KeyI') setStartTime(currentTime);
      if (e.code === 'KeyO') setEndTime(currentTime);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [video, currentTime, startTime, endTime]);

  const trimDuration = endTime - startTime;
  const startPct = video ? (startTime / video.duration) * 100 : 0;
  const endPct = video ? (endTime / video.duration) * 100 : 0;
  const currentPct = video ? (currentTime / video.duration) * 100 : 0;

  return (
    <div
      className="app"
      onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      {isDragging && <div className="drop-overlay">Drop video here</div>}

      <header className="header">
        <div className="logo">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <path d="M4 6h12v12H4V6z" stroke="currentColor" strokeWidth="2" />
            <path d="M16 8l4-1v10l-4-1V8z" stroke="currentColor" strokeWidth="2" />
            <path d="M7 10h6M7 14h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <span>Lossless Trim</span>
        </div>
        <p className="tagline">Trim without re-encoding. Original quality preserved.</p>
      </header>

      {isLoadingPreview && !video ? (
        <div className="empty-state">
          <h2>Loading video…</h2>
          <p>Generating a playable preview for this format.</p>
          <div className="progress-bar" style={{ width: 'min(320px, 80%)' }}>
            <div className="progress-fill" style={{ width: `${Math.max(previewProgress * 100, 2)}%` }} />
          </div>
          <span className="preview-loading-pct">{Math.round(previewProgress * 100)}%</span>
        </div>
      ) : !video ? (
        <div className="empty-state">
          <div className="empty-icon">
            <svg width="64" height="64" viewBox="0 0 64 64" fill="none">
              <rect x="8" y="16" width="36" height="32" rx="3" stroke="currentColor" strokeWidth="2" />
              <path d="M44 22l12-3v24l-12-3V22z" stroke="currentColor" strokeWidth="2" />
            </svg>
          </div>
          <h2>Open a video to get started</h2>
          <p>Drag and drop a file, or click below. No upload — everything stays on your machine.</p>
          <button className="btn btn-primary" onClick={handleOpen}>Choose Video</button>
        </div>
      ) : (
        <main className="workspace">
          <div className="video-container">
            {isLoadingPreview && (
              <div className="preview-loading">
                <p>Generating preview for playback…</p>
                <div className="progress-bar">
                  <div className="progress-fill" style={{ width: `${previewProgress * 100}%` }} />
                </div>
                <span className="preview-loading-pct">{Math.round(previewProgress * 100)}%</span>
              </div>
            )}
            <video
              ref={videoRef}
              src={videoUrl}
              onClick={(e) => { e.stopPropagation(); togglePlay(); }}
              onError={() => setStatus({
                type: 'error',
                message: 'Could not play this video. You can still set trim points on the timeline and export.',
              })}
            />
            {!isPlaying && !isLoadingPreview && (
              <div className="play-hint" onClick={(e) => { e.stopPropagation(); togglePlay(); }}>▶</div>
            )}
          </div>

          <div className="info-bar">
            <div className="info-left">
              <span className="filename">{video.name}</span>
              <span className="meta">
                {video.width}×{video.height} · {video.codec?.toUpperCase()} · {formatBitrate(video.bitrate)} · {formatBytes(video.size)}
              </span>
            </div>
            <button className="btn btn-ghost btn-open" onClick={handleOpen} disabled={isLoadingPreview}>
              Open New Video
            </button>
          </div>

          <div className="timeline-section">
            <div
              className="timeline"
              ref={timelineRef}
              onMouseDown={(e) => onTimelineMouseDown(e, 'seek')}
            >
              <div className="timeline-track" />
              <div className="timeline-excluded left" style={{ width: `${startPct}%` }} />
              <div
                className="timeline-selected"
                style={{ left: `${startPct}%`, width: `${endPct - startPct}%` }}
              />
              <div className="timeline-excluded right" style={{ width: `${100 - endPct}%` }} />
              <div className="timeline-playhead" style={{ left: `${currentPct}%` }} />
              <div
                className="timeline-handle start"
                style={{ left: `${startPct}%` }}
                onMouseDown={(e) => { e.stopPropagation(); onTimelineMouseDown(e, 'start'); }}
              />
              <div
                className="timeline-handle end"
                style={{ left: `${endPct}%` }}
                onMouseDown={(e) => { e.stopPropagation(); onTimelineMouseDown(e, 'end'); }}
              />
            </div>

            <div className="time-labels">
              <span>{formatTime(startTime)}</span>
              <span className="trim-duration">{formatTime(trimDuration)} selected</span>
              <span>{formatTime(endTime)}</span>
            </div>
          </div>

          <div className="controls">
            <div className="control-group">
              <button className="btn btn-ghost" onClick={togglePlay}>
                {isPlaying ? 'Pause' : 'Play'}
              </button>
              <button className="btn btn-ghost" onClick={() => setStartTime(currentTime)} title="Set in point (I)">
                Set In
              </button>
              <button className="btn btn-ghost" onClick={() => setEndTime(currentTime)} title="Set out point (O)">
                Set Out
              </button>
            </div>

            <button
              className="btn btn-primary btn-export"
              onClick={handleExport}
              disabled={isExporting || trimDuration < 0.1}
            >
              {isExporting ? `Exporting ${Math.round(exportProgress * 100)}%` : 'Export — Lossless Copy'}
            </button>
          </div>

          {isExporting && (
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${exportProgress * 100}%` }} />
            </div>
          )}

          {status && (
            <div className={`status ${status.type}`}>{status.message}</div>
          )}

          <p className="hint">
            Space to play · ← → to scrub · I / O to set in/out points · Uses stream copy — zero quality loss
          </p>
        </main>
      )}
    </div>
  );
}
