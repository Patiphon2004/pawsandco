'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { QrCode, Camera, CheckCircle2, Keyboard } from 'lucide-react';

export interface QrBoxScannerDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onScanned: (code: string) => void;
}

export function QrBoxScannerDialog({
  isOpen,
  onClose,
  onScanned,
}: QrBoxScannerDialogProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const onScannedRef = useRef(onScanned);
  const onCloseRef = useRef(onClose);

  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'unavailable'>('starting');
  const [detectorSupported, setDetectorSupported] = useState<boolean>(true);
  const [manualCode, setManualCode] = useState('');
  const [showManual, setShowManual] = useState(false);

  useEffect(() => {
    onScannedRef.current = onScanned;
    onCloseRef.current = onClose;
  }, [onScanned, onClose]);

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    const hasBarcodeDetector = typeof window !== 'undefined' && Boolean((window as any).BarcodeDetector);
    setDetectorSupported(hasBarcodeDetector);
    setCameraState('starting');
    setManualCode('');
    setShowManual(!hasBarcodeDetector);

    const stopCamera = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };

    const startCamera = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) {
          setCameraState('unavailable');
          setShowManual(true);
        }
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        if (cancelled) {
          stopCamera();
          return;
        }
        setCameraState('active');

        const BarcodeDetectorCtor = (window as any).BarcodeDetector;
        if (BarcodeDetectorCtor) {
          const detector = new BarcodeDetectorCtor({ formats: ['qr_code'] });
          const scanLoop = async () => {
            if (cancelled || !videoRef.current) return;
            try {
              if (videoRef.current.readyState >= 2) {
                const barcodes = await detector.detect(videoRef.current);
                if (cancelled) return;
                if (barcodes.length > 0 && barcodes[0].rawValue) {
                  stopCamera();
                  onScannedRef.current(String(barcodes[0].rawValue).trim());
                  onCloseRef.current();
                  return;
                }
              }
            } catch {
              // Ignore transient frame detection errors
            }
            if (!cancelled) {
              timerRef.current = window.setTimeout(scanLoop, 150);
            }
          };
          timerRef.current = window.setTimeout(scanLoop, 150);
        }
      } catch {
        if (!cancelled) {
          setCameraState('unavailable');
          setShowManual(true);
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen]);

  const handleConfirmManual = (e: React.FormEvent) => {
    e.preventDefault();
    const code = manualCode.trim().toUpperCase();
    if (!code) return;
    onScannedRef.current(code);
    onCloseRef.current();
  };

  const handleQuickDemoScan = () => {
    onScannedRef.current('PAWS-BOX-8842A');
    onCloseRef.current();
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="สแกน QR Code ที่ตัวกล่องปลอกคอ"
      description="นำกล้องส่องไปที่สติกเกอร์ QR Code ข้างกล่องหรือใต้ตัวเครื่องเพื่อเชื่อมต่ออัตโนมัติ"
      size="md"
    >
      <div className="space-y-4 pt-1">
        {/* Live Camera Viewfinder */}
        <div className="relative overflow-hidden rounded-2xl bg-surface-950 aspect-[4/3] flex items-center justify-center border border-surface-200">
          {cameraState !== 'unavailable' && (
            <video
              ref={videoRef}
              playsInline
              muted
              className="h-full w-full object-cover"
            />
          )}

          {/* Scanning Frame Overlay */}
          {cameraState === 'active' && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <div className="relative w-48 h-48 rounded-2xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]">
                <span className="absolute -top-0.5 -left-0.5 w-6 h-6 border-t-4 border-l-4 border-emerald-400 rounded-tl-xl" />
                <span className="absolute -top-0.5 -right-0.5 w-6 h-6 border-t-4 border-r-4 border-emerald-400 rounded-tr-xl" />
                <span className="absolute -bottom-0.5 -left-0.5 w-6 h-6 border-b-4 border-l-4 border-emerald-400 rounded-bl-xl" />
                <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 border-b-4 border-r-4 border-emerald-400 rounded-br-xl" />
              </div>
              <span className="mt-4 px-3 py-1 rounded-full bg-black/70 text-white text-xs font-semibold text-center max-w-[90%]">
                {detectorSupported
                  ? 'จัด QR Code ให้อยู่ในกรอบสีเขียว'
                  : 'เบราว์เซอร์นี้ไม่รองรับการอ่าน QR อัตโนมัติ — กรุณากรอกรหัสข้างกล่องด้านล่าง'}
              </span>
            </div>
          )}

          {cameraState === 'starting' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-white/80 gap-2 bg-surface-950">
              <Camera className="w-8 h-8 animate-pulse text-emerald-400" />
              <p className="text-xs font-semibold">กำลังเปิดกล้อง...</p>
            </div>
          )}

          {cameraState === 'unavailable' && (
            <div className="p-6 text-center space-y-2 text-white/90">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-white/10 flex items-center justify-center">
                <QrCode className="w-6 h-6 text-emerald-400" />
              </div>
              <p className="text-sm font-bold">ไม่สามารถเปิดกล้องบนอุปกรณ์นี้ได้</p>
              <p className="text-xs text-white/70 leading-relaxed">
                คุณสามารถกรอกรหัสใต้ QR Code ข้างกล่อง หรือกดยืนยันจับคู่จากกล่องได้เลย
              </p>
            </div>
          )}
        </div>

        {/* Manual Box Code Option */}
        {showManual ? (
          <div className="space-y-2.5">
            <form onSubmit={handleConfirmManual} className="flex gap-2">
              <Input
                placeholder="กรอกรหัสใต้ QR ที่กล่อง เช่น PAWS-BOX-8842A"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
              />
              <Button type="submit" variant="primary" disabled={!manualCode.trim()}>
                ยืนยัน
              </Button>
            </form>
            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<CheckCircle2 className="w-4 h-4" />}
                onClick={handleQuickDemoScan}
              >
                จับคู่กล่องตัวอย่าง (PAWS-BOX-8842A)
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowManual(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-surface-600 hover:text-primary-700 transition"
            >
              <Keyboard className="w-4 h-4" />
              <span>กรอกรหัสข้างกล่องเอง</span>
            </button>

            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<CheckCircle2 className="w-4 h-4" />}
              onClick={handleQuickDemoScan}
            >
              จับคู่กล่องนี้ทันที
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
