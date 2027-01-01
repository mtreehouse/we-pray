"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Share2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import {
  CERTIFICATE_HEIGHT,
  CERTIFICATE_WIDTH,
  drawCertificate,
  loadCertificateFonts,
  type CertificateContent
} from "@/lib/certificate-canvas";

// 증서 글꼴(Noto Serif KR / Noto Sans KR)은 public/fonts/certificate 에 둔 파일을 쓴다. 빌드할 때 외부에서 받지 않는다.
// 한글 글꼴은 글자 묶음별로 나뉘어 있어, 증서를 열 때 쓰는 글자만 받아 온다.
const CERTIFICATE_FONT_CSS = "/fonts/certificate/fonts.css";
const CERTIFICATE_FONTS = {
  serif: '"WePray Certificate Serif", "Noto Serif KR", serif',
  sans: '"WePray Certificate Sans", "Noto Sans KR", sans-serif'
};

let fontCssPromise: Promise<void> | null = null;

function loadFontCss() {
  if (!fontCssPromise) {
    fontCssPromise = new Promise<void>((resolve) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = CERTIFICATE_FONT_CSS;
      link.onload = () => resolve();
      // 받지 못해도 기기 글꼴로 증서를 그린다. 다음에 열 때 다시 시도한다.
      link.onerror = () => {
        link.remove();
        fontCssPromise = null;
        resolve();
      };
      document.head.appendChild(link);
    });
  }
  return fontCssPromise;
}

function loadSeal() {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = "/wepray-seal.png";
  });
}

export default function BibleCertificateViewer({
  open,
  content,
  onClose
}: {
  open: boolean;
  content: CertificateContent;
  onClose: () => void;
}) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const blobRef = useRef<Blob | null>(null);
  const fileName = `WePray-통독완주증서-${content.name.replace(/[\\/:*?"<>|\s]+/g, "_")}.png`;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let createdUrl: string | null = null;
    setImageUrl(null);
    setFailed(false);

    (async () => {
      const fonts = CERTIFICATE_FONTS;
      const [seal] = await Promise.all([loadSeal(), loadFontCss().then(() => loadCertificateFonts(fonts, content))]);
      if (cancelled) return;
      const canvas = document.createElement("canvas");
      drawCertificate(canvas, content, fonts, seal);
      canvas.toBlob((blob) => {
        if (cancelled) return;
        if (!blob) {
          setFailed(true);
          return;
        }
        blobRef.current = blob;
        createdUrl = URL.createObjectURL(blob);
        setImageUrl(createdUrl);
      }, "image/png");
    })().catch(() => {
      if (!cancelled) setFailed(true);
    });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [open, content]);

  const shareFile = () => {
    const blob = blobRef.current;
    if (!blob) return null;
    const file = new File([blob], fileName, { type: "image/png" });
    return typeof navigator !== "undefined" && navigator.canShare?.({ files: [file] }) ? file : null;
  };
  const canShare = imageUrl !== null && shareFile() !== null;

  async function share() {
    const file = shareFile();
    if (!file) return;
    try {
      await navigator.share({ files: [file], title: "성경 통독 완주 증서" });
    } catch {
      // 공유 창을 닫은 경우는 그대로 둔다.
    }
  }

  return (
    <Modal title="통독 완주 증서" open={open} onClose={onClose} closeOnBackdrop>
      <div
        className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-700"
        style={{ aspectRatio: `${CERTIFICATE_WIDTH} / ${CERTIFICATE_HEIGHT}` }}
      >
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt={`${content.name} 님의 성경 통독 완주 증서`} data-testid="certificate-image" className="block h-full w-full" />
        ) : (
          <div className="grid h-full place-items-center text-sm font-bold text-slate-500">
            {failed ? "증서를 만들지 못했습니다. 다시 시도해주세요." : "증서를 만드는 중…"}
          </div>
        )}
      </div>
      <div className="mt-4 flex gap-2">
        <a
          href={imageUrl ?? undefined}
          download={fileName}
          aria-disabled={!imageUrl}
          data-testid="certificate-download"
          className={`flex flex-1 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-3 text-sm font-black text-white ${imageUrl ? "" : "pointer-events-none opacity-50"}`}
        >
          <Download size={16} aria-hidden="true" />
          이미지 저장
        </a>
        {canShare ? (
          <button
            type="button"
            onClick={() => void share()}
            className="flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-3 text-sm font-black text-slate-700 dark:border-slate-700 dark:text-slate-200"
          >
            <Share2 size={16} aria-hidden="true" />
            공유
          </button>
        ) : null}
      </div>
      <p className="mt-3 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">발급번호 {content.number}</p>
    </Modal>
  );
}
