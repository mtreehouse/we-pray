#!/usr/bin/env node
// 성경 본문 데이터(prisma/bible.json) 검증.
//   node scripts/validate-bible-data.mjs [파일 경로] [--verbose]
// 오류(ERROR)가 있으면 종료 코드 1, 경고(WARN)만 있으면 0 으로 끝난다.
import { readFileSync } from "node:fs";

// [책 번호, 플랜 로직(src/lib/bible-plan*.ts)이 쓰는 책 코드, 이름, 장 수]
const CANON = [
  [1, "GEN", "창세기", 50], [2, "EXO", "출애굽기", 40], [3, "LEV", "레위기", 27], [4, "NUM", "민수기", 36], [5, "DEU", "신명기", 34],
  [6, "JOS", "여호수아", 24], [7, "JDG", "사사기", 21], [8, "RUT", "룻기", 4], [9, "1SA", "사무엘상", 31], [10, "2SA", "사무엘하", 24],
  [11, "1KI", "열왕기상", 22], [12, "2KI", "열왕기하", 25], [13, "1CH", "역대상", 29], [14, "2CH", "역대하", 36], [15, "EZR", "에스라", 10],
  [16, "NEH", "느헤미야", 13], [17, "EST", "에스더", 10], [18, "JOB", "욥기", 42], [19, "PSA", "시편", 150], [20, "PRO", "잠언", 31],
  [21, "ECC", "전도서", 12], [22, "SNG", "아가", 8], [23, "ISA", "이사야", 66], [24, "JER", "예레미야", 52], [25, "LAM", "예레미야애가", 5],
  [26, "EZK", "에스겔", 48], [27, "DAN", "다니엘", 12], [28, "HOS", "호세아", 14], [29, "JOL", "요엘", 3], [30, "AMO", "아모스", 9],
  [31, "OBA", "오바댜", 1], [32, "JON", "요나", 4], [33, "MIC", "미가", 7], [34, "NAH", "나훔", 3], [35, "HAB", "하박국", 3],
  [36, "ZEP", "스바냐", 3], [37, "HAG", "학개", 2], [38, "ZEC", "스가랴", 14], [39, "MAL", "말라기", 4], [40, "MAT", "마태복음", 28],
  [41, "MRK", "마가복음", 16], [42, "LUK", "누가복음", 24], [43, "JHN", "요한복음", 21], [44, "ACT", "사도행전", 28], [45, "ROM", "로마서", 16],
  [46, "1CO", "고린도전서", 16], [47, "2CO", "고린도후서", 13], [48, "GAL", "갈라디아서", 6], [49, "EPH", "에베소서", 6], [50, "PHP", "빌립보서", 4],
  [51, "COL", "골로새서", 4], [52, "1TH", "데살로니가전서", 5], [53, "2TH", "데살로니가후서", 3], [54, "1TI", "디모데전서", 6], [55, "2TI", "디모데후서", 4],
  [56, "TIT", "디도서", 3], [57, "PHM", "빌레몬서", 1], [58, "HEB", "히브리서", 13], [59, "JAS", "야고보서", 5], [60, "1PE", "베드로전서", 5],
  [61, "2PE", "베드로후서", 3], [62, "1JN", "요한일서", 5], [63, "2JN", "요한이서", 1], [64, "3JN", "요한삼서", 1], [65, "JUD", "유다서", 1],
  [66, "REV", "요한계시록", 22]
];
// 에스라 각 장의 절 수. 에스더(22,23,15,17,14,14,10,17,32,3)와 뒤섞였는지 확인하는 데 쓴다.
const KNOWN_VERSE_COUNTS = { EZR: [11, 70, 13, 24, 17, 22, 28, 36, 15, 44] };
// 두 번역본이 같은 절을 가리키는지 판단하는 책별 평균 유사도 하한. 정상인 책은 0.5 이상이다.
const MIN_BOOK_SIMILARITY = 0.35;

const args = process.argv.slice(2);
const verbose = args.includes("--verbose");
const file = args.find((arg) => !arg.startsWith("--")) ?? "prisma/bible.json";
const verses = JSON.parse(readFileSync(file, "utf8"));

const findings = { ERROR: [], WARN: [] };
function report(level, title, items = []) {
  findings[level].push({ title, items });
}
const ref = (v) => `${v.book_code} ${v.chapter}:${v.verse}`;
const verseNumber = (value) => (typeof value === "number" ? value : Number(String(value).match(/\d+/)?.[0]));

// 책별·장별로 묶기
const books = new Map();
for (const verse of verses) {
  if (!books.has(verse.book_number)) books.set(verse.book_number, { code: verse.book_code, name: verse.book_name, codes: new Set(), chapters: new Map(), verses: [] });
  const book = books.get(verse.book_number);
  book.codes.add(verse.book_code);
  book.verses.push(verse);
  if (!book.chapters.has(verse.chapter)) book.chapters.set(verse.chapter, []);
  book.chapters.get(verse.chapter).push(verse);
}

// 1. 책 구성
const missing = CANON.filter(([number]) => !books.has(number));
if (missing.length) report("ERROR", `빠진 책 ${missing.length}권`, missing.map(([number, code, name, chapters]) => `${number}번 ${name}(${code}) ${chapters}장`));
const unknown = [...books.keys()].filter((number) => !CANON.some(([n]) => n === number));
if (unknown.length) report("ERROR", "정경 목록에 없는 책 번호", unknown.map(String));

for (const [number, code, name, chapterCount] of CANON) {
  const book = books.get(number);
  if (!book) continue;
  if (book.codes.size > 1) report("ERROR", `${name}: 책 코드가 여러 개`, [[...book.codes].join(", ")]);
  if (book.code !== code) report("ERROR", `${name}: 책 코드 "${book.code}" 가 플랜 로직의 "${code}" 와 다름`, ["맥체인 트랙에서 빠지고 연대기순에서는 맨 뒤로 밀린다."]);
  const chapterNumbers = [...book.chapters.keys()].sort((a, b) => a - b);
  const expected = Array.from({ length: chapterCount }, (_, index) => index + 1);
  if (chapterNumbers.join() !== expected.join()) report("ERROR", `${name}: 장 구성이 다름 (기대 1~${chapterCount}장, 실제 ${chapterNumbers.length}개 장)`);
  const known = KNOWN_VERSE_COUNTS[code];
  if (known) {
    const actual = expected.map((chapter) => book.chapters.get(chapter)?.length ?? 0);
    if (actual.join() !== known.join()) report("ERROR", `${name}: 장별 절 수가 다름`, [`기대 ${known.join(",")}`, `실제 ${actual.join(",")}`]);
  }
}

// 2. 절 번호: 중복, 중간에 빠진 절, 여러 절을 합친 항목
const duplicates = [];
const gaps = [];
const merged = [];
for (const book of books.values()) {
  for (const [chapter, list] of book.chapters) {
    const seen = new Set();
    let covered = 0;
    for (const verse of list) {
      const number = verseNumber(verse.verse);
      if (seen.has(number)) duplicates.push(ref(verse));
      seen.add(number);
      const range = typeof verse.verse === "string" ? verse.verse.match(/(\d+)\D+(\d+)/) : null;
      if (range) merged.push(ref(verse));
      if (number > covered + 1) gaps.push(`${book.code} ${chapter}:${covered + 1}${number - covered > 2 ? "-" + (number - 1) : ""}`);
      covered = Math.max(covered, range ? Number(range[2]) : number);
    }
  }
}
if (duplicates.length) report("ERROR", `중복된 절 ${duplicates.length}개`, duplicates);
if (gaps.length) report("WARN", `중간에 빠진 절 ${gaps.length}곳`, gaps);
if (merged.length) report("WARN", `여러 절을 합친 항목 ${merged.length}개 (첫 절 번호로 저장됨)`, merged);

// 3. 번역본
const translationCodes = [...new Set(verses.flatMap((verse) => Object.keys(verse.translations)))].sort();
for (const code of translationCodes) {
  const absent = verses.filter((verse) => typeof verse.translations[code] !== "string" || !verse.translations[code].trim());
  if (absent.length) {
    const byBook = new Map();
    for (const verse of absent) byBook.set(verse.book_code, (byBook.get(verse.book_code) ?? 0) + 1);
    report("WARN", `${code} 본문이 없는 절 ${absent.length}개`, verbose ? absent.map(ref) : [...byBook].map(([book, count]) => `${book} ${count}개`));
  }
}

// 두 번역본이 같은 절인지: 글자 2개씩 묶음이 겹치는 비율(Dice)의 책별 평균
function bigrams(text) {
  const clean = text.replace(/[^가-힣]/g, "");
  const set = new Set();
  for (let index = 0; index < clean.length - 1; index += 1) set.add(clean.slice(index, index + 2));
  return set;
}
function similarity(a, b) {
  const left = bigrams(a);
  const right = bigrams(b);
  if (!left.size || !right.size) return null;
  let shared = 0;
  for (const item of left) if (right.has(item)) shared += 1;
  return (2 * shared) / (left.size + right.size);
}
if (translationCodes.length >= 2) {
  const [first, second] = translationCodes;
  for (const book of books.values()) {
    const scores = book.verses
      .filter((verse) => verse.translations[first] && verse.translations[second])
      .map((verse) => similarity(verse.translations[first], verse.translations[second]))
      .filter((score) => score !== null);
    const average = scores.reduce((sum, score) => sum + score, 0) / (scores.length || 1);
    if (scores.length && average < MIN_BOOK_SIMILARITY) {
      const sample = book.verses[0];
      report("ERROR", `${book.name}(${book.code}): ${first} 와 ${second} 가 서로 다른 본문 (평균 유사도 ${average.toFixed(2)})`, [
        `${ref(sample)} ${first}: ${String(sample.translations[first]).slice(0, 40)}`,
        `${ref(sample)} ${second}: ${String(sample.translations[second]).slice(0, 40)}`
      ]);
    }
  }
}

// 4. 본문 문자열
const checks = [
  ["제어 문자", /[\u0000-\u0008\u000b-\u001f]/],
  ["각주 번호가 남은 본문 (예: 1), 2))", /\d\)/],
  ["본문 대신 안내 문구 (없음/…절에 포함되어 있음)", /^\(없음\)|\(\d+절에 포함되어 있음\)/],
  ["연속 공백 또는 앞뒤 공백", /^\s|\s$| {2,}/]
];
for (const [title, pattern] of checks) {
  const hits = [];
  for (const verse of verses) {
    for (const [code, text] of Object.entries(verse.translations)) {
      if (typeof text === "string" && pattern.test(text)) hits.push(`${ref(verse)} ${code}`);
    }
  }
  if (hits.length) report("WARN", `${title}: ${hits.length}개`, hits);
}

// 출력
const chapterTotal = [...books.values()].reduce((sum, book) => sum + book.chapters.size, 0);
console.log(`${file}: ${books.size}권 / ${chapterTotal}장 / ${verses.length}절 항목 / 번역본 ${translationCodes.join(", ")}`);
for (const level of ["ERROR", "WARN"]) {
  for (const { title, items } of findings[level]) {
    console.log(`\n[${level}] ${title}`);
    const shown = verbose ? items : items.slice(0, 12);
    for (const item of shown) console.log(`  - ${item}`);
    if (shown.length < items.length) console.log(`  … 외 ${items.length - shown.length}개 (--verbose 로 전체 보기)`);
  }
}
console.log(`\n오류 ${findings.ERROR.length}건, 경고 ${findings.WARN.length}건`);
process.exit(findings.ERROR.length ? 1 : 0);
