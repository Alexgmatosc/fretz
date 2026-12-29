import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearCustomExportBg,
  loadCustomExportBg,
  saveCustomExportBg,
} from '../../../store/persistence';
import { useStudioStore } from '../studioStore';

/**
 * Hydrates, uploads, and clears custom studio background images in IndexedDB.
 */
export function useCustomBackground() {
  const [customBgUrl, setCustomBgUrl] = useState<string | null>(null);
  const customImageRef = useRef<HTMLImageElement | null>(null);
  const setBgPreset = useStudioStore((s) => s.setBgPreset);

  useEffect(() => {
    let active = true;
    void loadCustomExportBg().then((dataUrl) => {
      if (!active || !dataUrl) return;
      setCustomBgUrl(dataUrl);
      const img = new Image();
      img.onload = () => {
        if (active) customImageRef.current = img;
      };
      img.src = dataUrl;
    });
    return () => {
      active = false;
    };
  }, []);

  const handleUploadCustomBg = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : null;
        if (!dataUrl) return;
        setCustomBgUrl(dataUrl);
        setBgPreset('custom');
        void saveCustomExportBg(dataUrl);
        const img = new Image();
        img.onload = () => {
          customImageRef.current = img;
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    },
    [setBgPreset],
  );

  const handleClearCustomBg = useCallback(() => {
    setCustomBgUrl(null);
    customImageRef.current = null;
    setBgPreset('dynamic');
    void clearCustomExportBg();
  }, [setBgPreset]);

  return {
    customBgUrl,
    customImageRef,
    handleUploadCustomBg,
    handleClearCustomBg,
  };
}
