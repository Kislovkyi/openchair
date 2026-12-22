"use client";

import { Camera, Check, Loader2, Trash2, X, ZoomIn } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { setStaffPhoto } from "@/app/admin/actions/team";
import { StaffAvatar } from "@/components/ui/staff-avatar";

const VIEW = 240; // crop circle, CSS px
const OUT = 800; // uploaded square, px

type Crop = { url: string; img: HTMLImageElement; zoom: number; x: number; y: number };

/**
 * Portrait for website, booking and calendar. Pick a photo (camera or
 * library), then move and zoom it in the circle – like setting a profile
 * picture in any messenger. The phone crops it to 800 px before upload.
 */
export function PhotoUpload({ staffId, name, color, photoUrl: initial }: { staffId: string; name: string; color: string; photoUrl: string | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [photoUrl, setPhotoUrl] = useState(initial);
  const [crop, setCrop] = useState<Crop | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // free the local preview when it is replaced or the form closes
  const previewUrl = crop?.url;
  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const send = (form: FormData) =>
    startTransition(async () => {
      setError(null);
      form.set("staffId", staffId);
      const res = await setStaffPhoto(form);
      if (!res.ok) return setError(res.error);
      setPhotoUrl(res.photoUrl);
      setCrop(null);
      router.refresh();
    });

  const pick = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const base = Math.max(VIEW / img.naturalWidth, VIEW / img.naturalHeight);
      // start centred, slightly towards the top where faces usually are
      setCrop({ url, img, zoom: 1, x: (VIEW - img.naturalWidth * base) / 2, y: Math.min(0, (VIEW - img.naturalHeight * base) / 3) });
    };
    img.onerror = () => setError("The browser cannot open this image format. Choose a JPG or PNG.");
    img.src = url;
    if (input.current) input.current.value = "";
  };

  const confirm = () => {
    if (!crop) return;
    const scale = Math.max(VIEW / crop.img.naturalWidth, VIEW / crop.img.naturalHeight) * crop.zoom;
    const canvas = document.createElement("canvas");
    canvas.width = OUT;
    canvas.height = OUT;
    canvas.getContext("2d")?.drawImage(crop.img, -crop.x / scale, -crop.y / scale, VIEW / scale, VIEW / scale, 0, 0, OUT, OUT);
    canvas.toBlob(
      (blob) => {
        if (!blob) return setError("The image could not be processed.");
        const form = new FormData();
        form.set("photo", blob, "portrait.jpg");
        send(form);
      },
      "image/jpeg",
      0.9,
    );
  };

  const fileInput = <input ref={input} type="file" accept="image/*" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} tabIndex={-1} />;

  if (crop) {
    return (
      <div className="flex flex-col items-center gap-4 rounded-2xl border border-fg/10 bg-page/60 p-5">
        {fileInput}
        <p className="text-sm text-fg-muted">Move and zoom until the face fills the circle.</p>
        <Cropper crop={crop} onChange={setCrop} />
        <label className="flex w-full max-w-60 items-center gap-3">
          <ZoomIn className="size-4 shrink-0 text-fg-faint" aria-hidden />
          <input
            type="range"
            min={1}
            max={4}
            step={0.01}
            value={crop.zoom}
            onChange={(e) => setCrop(zoomTo(crop, Number(e.target.value)))}
            className="w-full accent-accent"
            aria-label="Zoom"
          />
        </label>
        {error && <p className="text-xs text-danger">{error}</p>}
        <div className="flex w-full gap-2">
          <button type="button" disabled={pending} onClick={confirm} className="btn btn-primary h-11 min-h-0 flex-1 text-sm">
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Apply
          </button>
          <button type="button" disabled={pending} onClick={() => setCrop(null)} className="btn btn-ghost h-11 min-h-0 px-4 text-sm" aria-label="Cancel">
            <X className="size-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-4">
      {fileInput}
      <span className="relative">
        <StaffAvatar name={name} photoUrl={photoUrl} color={color} size={88} priority />
        {pending && (
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-page/60">
            <Loader2 className="size-6 animate-spin" />
          </span>
        )}
      </span>
      <div className="flex flex-col items-start gap-2">
        <button type="button" disabled={pending} onClick={() => input.current?.click()} className="btn btn-ghost h-10 min-h-0 px-4 text-sm">
          <Camera className="size-4" /> {photoUrl ? "Change photo" : "Add photo"}
        </button>
        {photoUrl && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              const form = new FormData();
              form.set("remove", "1");
              send(form);
            }}
            className="inline-flex items-center gap-1.5 text-xs text-fg-faint hover:text-danger"
          >
            <Trash2 className="size-3.5" /> Remove
          </button>
        )}
        {error ? <p className="text-xs text-danger">{error}</p> : <p className="text-xs text-fg-faint">Face clearly visible, ideally on a plain background.</p>}
      </div>
    </div>
  );
}

function clamp(crop: Crop): Crop {
  const scale = Math.max(VIEW / crop.img.naturalWidth, VIEW / crop.img.naturalHeight) * crop.zoom;
  const w = crop.img.naturalWidth * scale;
  const h = crop.img.naturalHeight * scale;
  return { ...crop, x: Math.min(0, Math.max(VIEW - w, crop.x)), y: Math.min(0, Math.max(VIEW - h, crop.y)) };
}

/** Zoom around the centre of the circle. */
function zoomTo(crop: Crop, zoom: number): Crop {
  const k = zoom / crop.zoom;
  const c = VIEW / 2;
  return clamp({ ...crop, zoom, x: c - (c - crop.x) * k, y: c - (c - crop.y) * k });
}

function Cropper({ crop, onChange }: { crop: Crop; onChange: (c: Crop) => void }) {
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const scale = Math.max(VIEW / crop.img.naturalWidth, VIEW / crop.img.naturalHeight) * crop.zoom;
  return (
    <div
      className="relative cursor-grab touch-none overflow-hidden rounded-full bg-panel ring-2 ring-accent/70 select-none active:cursor-grabbing"
      style={{ width: VIEW, height: VIEW }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { px: e.clientX, py: e.clientY, x: crop.x, y: crop.y };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d) onChange(clamp({ ...crop, x: d.x + e.clientX - d.px, y: d.y + e.clientY - d.py }));
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onWheel={(e) => onChange(zoomTo(crop, Math.min(4, Math.max(1, crop.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)))))}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- local preview of the picked file */}
      <img
        src={crop.url}
        alt=""
        draggable={false}
        className="pointer-events-none absolute top-0 left-0 max-w-none origin-top-left"
        style={{ width: crop.img.naturalWidth, height: crop.img.naturalHeight, transform: `translate(${crop.x}px, ${crop.y}px) scale(${scale})` }}
      />
    </div>
  );
}
