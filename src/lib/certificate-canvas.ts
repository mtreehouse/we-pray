// 통독 완주 증서를 캔버스에 그린다. 화면에 보이는 증서와 내려받는 이미지가 같은 그림이 되도록
// 한 함수로만 그린다. 좌표는 A4 비율(794 x 1123) 기준이다.

export const CERTIFICATE_WIDTH = 794;
export const CERTIFICATE_HEIGHT = 1123;

export type CertificateContent = {
  name: string;
  number: string;
  /** YYYY-MM-DD */
  issuedDate: string;
  roomTitle: string;
  /** 예: "성경 전체 (66권 1,189장) · 정주행" */
  scopeText: string;
  /** 예: "2026. 5. 29. ~ 2026. 6. 28." */
  periodText: string;
  /** 나눔까지 모두 채웠으면 문구에 나눔이 들어간다. */
  includeSharing: boolean;
  verse: { text: string; citation: string } | null;
};

export type CertificateFonts = { serif: string; sans: string };

const LAUREL_LEAVES: Array<[number, number, number]> = [
  [18, 52, -70], [21, 68, -55], [28, 82, -40], [39, 94, -25], [52, 103, -10], [13, 38, -95],
  [102, 52, 70], [99, 68, 55], [92, 82, 40], [81, 94, 25], [68, 103, 10], [107, 38, 95]
];

export function certificateBodyLines(includeSharing: boolean) {
  return includeSharing
    ? ["말씀 통독의 모든 날을 빠짐없이 읽고", "날마다 묵상을 나누며 끝까지 걸어온 걸음을", "축하하고 축복합니다."]
    : ["말씀 통독의 모든 날을 빠짐없이 읽으며", "끝까지 걸어온 걸음을 축하하고 축복합니다."];
}

/** "2026-12-31" → "2026년 12월 31일" */
export function formatCertificateIssuedDate(dateKey: string) {
  const [year, month, day] = dateKey.slice(0, 10).split("-").map(Number);
  return `${year}년 ${month}월 ${day}일`;
}

/** "2026-05-29", "2026-06-28" → "2026. 5. 29. ~ 2026. 6. 28." */
export function formatCertificatePeriod(startDate: string | null, endDate: string | null) {
  const format = (dateKey: string) => {
    const [year, month, day] = dateKey.slice(0, 10).split("-").map(Number);
    return `${year}. ${month}. ${day}.`;
  };
  if (!startDate || !endDate) return "";
  return `${format(startDate)} ~ ${format(endDate)}`;
}

const SCOPE_TEXT: Record<string, string> = {
  ALL: "성경 전체", 전체: "성경 전체",
  OLD_TESTAMENT: "구약", 구약: "구약",
  NEW_TESTAMENT: "신약", 신약: "신약"
};

const PLAN_TYPE_TEXT: Record<string, string> = {
  SEQUENTIAL: "정주행", CHRONOLOGICAL: "연대기순", PARALLEL: "병행", MCHEYNE: "맥체인", HISTORICAL: "역사순"
};

/** 예: "성경 전체 (66권 1,189장) · 정주행" */
export function formatCertificateScope(scope: string, planType: string, bookCount: number, chapterCount: number) {
  const scopeText = SCOPE_TEXT[scope] ?? scope;
  const planText = PLAN_TYPE_TEXT[planType] ?? planType;
  return `${scopeText} (${bookCount}권 ${chapterCount.toLocaleString("ko-KR")}장) · ${planText}`;
}

/** 캔버스에 쓸 글꼴 조각을 미리 받아 둔다(한글 글꼴은 쓰는 글자만 나눠 받는다). */
export async function loadCertificateFonts(fonts: CertificateFonts, content: CertificateContent) {
  if (typeof document === "undefined" || !document.fonts) return;
  const serifText = `성경 통독 완주 증서 WePray ${content.name} ${content.verse?.text ?? ""}“”`;
  const sansText = [
    "WePray 발급번호 통독 방 범위 기간 함께 읽는 말씀, 함께 하는 기도 년 월 일",
    content.number, content.roomTitle, content.scopeText, content.periodText,
    content.verse?.citation ?? "", ...certificateBodyLines(true), ...certificateBodyLines(false)
  ].join(" ");
  // 대체 글꼴(Fallback)은 기기에 없으면 받기에 실패하므로, 실제 글꼴만 골라 받고 하나가 실패해도 나머지는 기다린다.
  const primary = (family: string) => family.split(",")[0].trim();
  await Promise.allSettled([
    document.fonts.load(`900 44px ${primary(fonts.serif)}`, serifText),
    document.fonts.load(`400 16px ${primary(fonts.serif)}`, serifText),
    document.fonts.load(`500 16px ${primary(fonts.sans)}`, sansText),
    document.fonts.load(`700 16px ${primary(fonts.sans)}`, sansText)
  ]);
}

function spacedWidth(ctx: CanvasRenderingContext2D, text: string, spacing: number) {
  const chars = [...text];
  return chars.reduce((sum, char) => sum + ctx.measureText(char).width, 0) + spacing * Math.max(0, chars.length - 1);
}

/** 글자 사이를 띄워 가운데 정렬로 쓴다. 그린 폭을 돌려준다. */
function drawSpacedCentered(ctx: CanvasRenderingContext2D, text: string, centerX: number, y: number, spacing: number) {
  const width = spacedWidth(ctx, text, spacing);
  let x = centerX - width / 2;
  ctx.textAlign = "left";
  for (const char of [...text]) {
    ctx.fillText(char, x, y);
    x += ctx.measureText(char).width + spacing;
  }
  return width;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

/** 폭에 맞을 때까지 글자 크기를 줄이고, 그래도 넘치면 끝을 … 으로 줄인다. */
function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, font: (size: number) => string, size: number, minSize: number) {
  let current = size;
  ctx.font = font(current);
  while (current > minSize && ctx.measureText(text).width > maxWidth) {
    current -= 0.5;
    ctx.font = font(current);
  }
  let shown = text;
  while (shown.length > 1 && ctx.measureText(shown).width > maxWidth) {
    shown = [...shown].slice(0, -2).join("") + "…";
  }
  return shown;
}

function drawLaurel(ctx: CanvasRenderingContext2D, left: number, top: number, size: number) {
  const unit = size / 120;
  ctx.save();
  ctx.translate(left, top);
  ctx.scale(unit, unit);
  ctx.strokeStyle = "#d4a72c";
  ctx.fillStyle = "#d4a72c";
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(60, 108);
  ctx.bezierCurveTo(30, 100, 14, 76, 16, 44);
  ctx.moveTo(60, 108);
  ctx.bezierCurveTo(90, 100, 106, 76, 104, 44);
  ctx.stroke();
  for (const [x, y, rotation] of LAUREL_LEAVES) {
    ctx.beginPath();
    ctx.ellipse(x, y, 9, 4, (rotation * Math.PI) / 180, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 증서를 그린다. canvas 의 크기는 이 함수가 정한다(scale 배 해상도).
 * seal 은 /wepray-seal.png 를 읽어 둔 이미지다.
 */
export function drawCertificate(
  canvas: HTMLCanvasElement,
  content: CertificateContent,
  fonts: CertificateFonts,
  seal: CanvasImageSource | null,
  scale = 2
) {
  canvas.width = CERTIFICATE_WIDTH * scale;
  canvas.height = CERTIFICATE_HEIGHT * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const serif = (weight: number, size: number) => `${weight} ${size}px ${fonts.serif}`;
  const sans = (weight: number, size: number) => `${weight} ${size}px ${fonts.sans}`;
  const centerX = CERTIFICATE_WIDTH / 2;

  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.textBaseline = "middle";

  // 바탕
  const background = ctx.createLinearGradient(0, 0, CERTIFICATE_WIDTH * 0.55, CERTIFICATE_HEIGHT);
  background.addColorStop(0, "#eef2ff");
  background.addColorStop(0.45, "#fdf4ff");
  background.addColorStop(1, "#f0fdfa");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, CERTIFICATE_WIDTH, CERTIFICATE_HEIGHT);

  // 안쪽 종이
  roundRect(ctx, 40, 40, CERTIFICATE_WIDTH - 80, CERTIFICATE_HEIGHT - 80, 36);
  ctx.fillStyle = "rgba(255,255,255,0.82)";
  ctx.fill();
  ctx.strokeStyle = "#c7d2fe";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 발급번호
  ctx.font = sans(500, 12);
  ctx.fillStyle = "#64748b";
  ctx.textAlign = "left";
  ctx.fillText(`발급번호 ${content.number}`, 80, 79);

  // 머리
  ctx.font = sans(700, 16);
  ctx.fillStyle = "#6366f1";
  drawSpacedCentered(ctx, "WePray", centerX, 118, 3.2);

  ctx.font = serif(900, 44);
  ctx.fillStyle = "#312e81";
  drawSpacedCentered(ctx, "성경 통독 완주 증서", centerX, 180, 3.5);

  drawLaurel(ctx, centerX - 75, 243, 150);

  // 이름
  const nameSpacing = 8;
  let nameSize = 50;
  ctx.font = serif(900, nameSize);
  while (nameSize > 22 && spacedWidth(ctx, content.name, nameSpacing * (nameSize / 50)) > 560) {
    nameSize -= 1;
    ctx.font = serif(900, nameSize);
  }
  ctx.fillStyle = "#1e1b4b";
  drawSpacedCentered(ctx, content.name, centerX, 442, nameSpacing * (nameSize / 50));

  // 본문
  const bodyLines = certificateBodyLines(content.includeSharing);
  ctx.font = sans(500, 19);
  ctx.fillStyle = "#334155";
  ctx.textAlign = "center";
  let y = 512;
  for (const line of bodyLines) {
    ctx.fillText(line, centerX, y);
    y += 36;
  }

  // 통독 정보
  const boxTop = y - 36 + 46;
  const boxHeight = 143;
  roundRect(ctx, 111, boxTop, 572, boxHeight, 20);
  ctx.fillStyle = "#f8fafc";
  ctx.fill();
  const rows: Array<[string, string]> = [
    ["통독 방", content.roomTitle],
    ["통독 범위", content.scopeText],
    ["통독 기간", content.periodText]
  ];
  rows.forEach(([label, value], index) => {
    const rowY = boxTop + 36 + index * 36;
    ctx.textAlign = "left";
    ctx.font = sans(700, 15.5);
    ctx.fillStyle = "#6366f1";
    ctx.fillText(label, 137, rowY);
    ctx.fillStyle = "#1e293b";
    const shown = fitText(ctx, value, 416, (size) => sans(700, size), 15.5, 11);
    ctx.fillText(shown, 241, rowY);
  });

  // 성경 구절
  if (content.verse) {
    const verseY = boxTop + boxHeight + 41;
    ctx.textAlign = "center";
    ctx.fillStyle = "#475569";
    const verseText = fitText(ctx, `“${content.verse.text}”`, 600, (size) => serif(400, size), 16, 11);
    ctx.fillText(verseText, centerX, verseY);
    ctx.font = sans(700, 13);
    ctx.fillStyle = "#0f766e";
    ctx.fillText(content.verse.citation, centerX, verseY + 27);
  }

  // 발급일
  ctx.font = sans(700, 19);
  ctx.fillStyle = "#1e293b";
  drawSpacedCentered(ctx, formatCertificateIssuedDate(content.issuedDate), centerX, 911, 1.1);

  // 발급 기관(가운데) + 오른쪽 끝에 걸쳐 찍은 도장
  ctx.font = serif(900, 38);
  ctx.fillStyle = "#312e81";
  const issuerWidth = drawSpacedCentered(ctx, "WePray", centerX, 1000, 2.3);
  ctx.font = sans(500, 13);
  ctx.fillStyle = "#64748b";
  ctx.textAlign = "center";
  const tagline = "함께 읽는 말씀, 함께 하는 기도";
  ctx.fillText(tagline, centerX, 1034);
  const blockWidth = Math.max(issuerWidth, ctx.measureText(tagline).width);

  if (seal) {
    const sealSize = 108;
    ctx.save();
    ctx.translate(centerX + blockWidth / 2 - 22 + sealSize / 2, 1012);
    ctx.rotate((-9 * Math.PI) / 180);
    ctx.globalAlpha = 0.9;
    ctx.globalCompositeOperation = "multiply";
    ctx.drawImage(seal, -sealSize / 2, -sealSize / 2, sealSize, sealSize);
    ctx.restore();
  }
}
