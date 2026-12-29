import { create } from 'zustand';
import type { SafeZonePresetId } from '../../components/export/safeZoneSpecs';
import type {
  ExportAspectRatio,
  ExportBackgroundPresetId,
  ExportRangeMode,
  ExportTabStyle,
} from '../../core/export/VideoExportEngine';

export interface StudioState {
  aspectRatio: ExportAspectRatio;
  exportResolution: '1080p' | '720p';
  exportFps: 90 | 60 | 30;
  rangeMode: ExportRangeMode;
  customStartBar: number;
  customEndBar: number;
  bgPreset: ExportBackgroundPresetId;
  bgBlurPx: number;
  vignetteStrength: number;
  cameraZoom: number;
  tabStyle: ExportTabStyle;
  safeZone: SafeZonePresetId;
  showHeader: boolean;
  showWatermark: boolean;
  customTitle: string;
  customArtist: string;
  customTrackName: string;

  setAspectRatio: (ratio: ExportAspectRatio) => void;
  setExportResolution: (res: '1080p' | '720p') => void;
  setExportFps: (fps: 90 | 60 | 30) => void;
  setRangeMode: (mode: ExportRangeMode) => void;
  setCustomStartBar: (bar: number) => void;
  setCustomEndBar: (bar: number) => void;
  setBgPreset: (preset: ExportBackgroundPresetId) => void;
  setBgBlurPx: (px: number) => void;
  setVignetteStrength: (strength: number) => void;
  setCameraZoom: (zoom: number) => void;
  setTabStyle: (style: ExportTabStyle) => void;
  setSafeZone: (zone: SafeZonePresetId) => void;
  setShowHeader: (show: boolean) => void;
  setShowWatermark: (show: boolean) => void;
  setCustomTitle: (title: string) => void;
  setCustomArtist: (artist: string) => void;
  setCustomTrackName: (trackName: string) => void;
  syncInitialRange: (
    loopStartMeasure: number | null,
    loopEndMeasure: number | null,
    measureCount: number,
  ) => void;
}

export const useStudioStore = create<StudioState>((set) => ({
  aspectRatio: '9:16',
  exportResolution: '1080p',
  exportFps: 60,
  rangeMode: 'full',
  customStartBar: 1,
  customEndBar: 8,
  bgPreset: 'dynamic',
  bgBlurPx: 8,
  vignetteStrength: 0.55,
  cameraZoom: 1.0,
  tabStyle: 'minimal',
  safeZone: 'off',
  showHeader: true,
  showWatermark: true,
  customTitle: '',
  customArtist: '',
  customTrackName: '',

  setAspectRatio: (aspectRatio) => set({ aspectRatio }),
  setExportResolution: (exportResolution) => set({ exportResolution }),
  setExportFps: (exportFps) => set({ exportFps }),
  setRangeMode: (rangeMode) => set({ rangeMode }),
  setCustomStartBar: (customStartBar) => set({ customStartBar }),
  setCustomEndBar: (customEndBar) => set({ customEndBar }),
  setBgPreset: (bgPreset) => set({ bgPreset }),
  setBgBlurPx: (bgBlurPx) => set({ bgBlurPx }),
  setVignetteStrength: (vignetteStrength) => set({ vignetteStrength }),
  setCameraZoom: (cameraZoom) => set({ cameraZoom }),
  setTabStyle: (tabStyle) => set({ tabStyle }),
  setSafeZone: (safeZone) => set({ safeZone }),
  setShowHeader: (showHeader) => set({ showHeader }),
  setShowWatermark: (showWatermark) => set({ showWatermark }),
  setCustomTitle: (customTitle) => set({ customTitle }),
  setCustomArtist: (customArtist) => set({ customArtist }),
  setCustomTrackName: (customTrackName) => set({ customTrackName }),
  syncInitialRange: (loopStartMeasure, loopEndMeasure, measureCount) => {
    const hasLoop = loopStartMeasure !== null && loopEndMeasure !== null;
    set({
      rangeMode: hasLoop ? 'loop' : 'full',
      customStartBar: loopStartMeasure !== null ? loopStartMeasure + 1 : 1,
      customEndBar:
        loopEndMeasure !== null ? loopEndMeasure + 1 : Math.max(1, Math.min(8, measureCount || 8)),
    });
  },
}));
