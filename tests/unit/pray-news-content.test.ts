import { describe, expect, it } from "vitest";
import {
  getPrayNewsPlainText,
  isPrayNewsHtml,
  normalizePrayNewsContentHtml,
  plainTextToPrayNewsHtml,
  sanitizePrayNewsHtml,
  toPrayNewsDisplayHtml
} from "@/lib/pray-news-content";

describe("isPrayNewsHtml", () => {
  it("태그가 있으면 HTML로 본다", () => {
    expect(isPrayNewsHtml("<p>안녕하세요</p>")).toBe(true);
    expect(isPrayNewsHtml("줄바꿈<br>포함")).toBe(true);
  });

  it("부등호만 있는 일반 글은 HTML이 아니다", () => {
    expect(isPrayNewsHtml("1 < 2 그리고 3 > 2")).toBe(false);
    expect(isPrayNewsHtml("그냥 글")).toBe(false);
  });

  it("연속 호출해도 결과가 같다 (전역 정규식 상태가 남지 않는다)", () => {
    expect([1, 2, 3].map(() => isPrayNewsHtml("<p>a</p>"))).toEqual([true, true, true]);
  });
});

describe("plainTextToPrayNewsHtml: 일반 글 → HTML", () => {
  it("특수문자를 이스케이프하고 줄바꿈을 <br>로 바꾼다", () => {
    expect(plainTextToPrayNewsHtml("1 < 2 & \"따옴표\"\n둘째 줄\r\n셋째 줄")).toBe(
      "1 &lt; 2 &amp; &quot;따옴표&quot;<br>둘째 줄<br>셋째 줄"
    );
  });

  it("http(s) 주소를 새 창 링크로 만든다", () => {
    expect(plainTextToPrayNewsHtml("신청: https://example.com/form 까지")).toBe(
      '신청: <a href="https://example.com/form" target="_blank" rel="noreferrer">https://example.com/form</a> 까지'
    );
  });
});

describe("sanitizePrayNewsHtml: 위험 요소 제거", () => {
  it.each([
    ["script", "<p>글</p><script>alert(1)</script>"],
    ["대소문자 섞은 script", "<p>글</p><ScRiPt src=//evil.example/x.js></sCrIpT>"],
    ["style", "<p>글</p><style>body{display:none}</style>"],
    ["iframe", '<p>글</p><iframe src="https://evil.example"></iframe>'],
    ["object", "<p>글</p><object data=x></object>"],
    ["embed", "<p>글</p><embed src=x></embed>"],
    ["svg", "<p>글</p><svg onload=alert(1)><circle/></svg>"],
    ["주석", "<p>글</p><!-- <script>alert(1)</script> -->"]
  ])("%s 블록은 내용까지 통째로 지운다", (_label, html) => {
    expect(sanitizePrayNewsHtml(html)).toBe("<p>글</p>");
  });

  it("조각내어 숨긴 script 태그도 남지 않는다", () => {
    const result = sanitizePrayNewsHtml("<scr<script></script>ipt>alert(1)</scr<script></script>ipt>");
    expect(result).not.toMatch(/<\s*\/?\s*script/i);
  });

  it("허용하지 않는 태그는 지우고 안쪽 글자는 남긴다", () => {
    expect(sanitizePrayNewsHtml("<form><input value=x><button>보내기</button></form><p>본문</p>")).toBe("보내기<p>본문</p>");
    expect(sanitizePrayNewsHtml("<marquee>흐르는 글</marquee>")).toBe("흐르는 글");
  });

  it("이벤트 핸들러 같은 허용되지 않은 속성은 버린다", () => {
    expect(sanitizePrayNewsHtml('<p onclick="alert(1)" onmouseover=alert(2) id="x" class="y">글</p>')).toBe("<p>글</p>");
    expect(sanitizePrayNewsHtml('<img src="https://example.com/a.png" onerror="alert(1)">')).not.toContain("onerror");
  });

  it("b→strong, i→em, h1→h2, h4→h3 으로 태그를 정리한다", () => {
    expect(sanitizePrayNewsHtml("<b>굵게</b><i>기울임</i><h1>제목</h1><h4>소제목</h4>")).toBe(
      "<strong>굵게</strong><em>기울임</em><h2>제목</h2><h3>소제목</h3>"
    );
  });

  it("빈 p / div 는 지우고 앞뒤 공백을 다듬는다", () => {
    expect(sanitizePrayNewsHtml("  <p></p><div>  </div><p>내용</p>  ")).toBe("<p>내용</p>");
  });

  it("br / hr 은 속성 없이 남기고, 닫는 태그 형태는 지운다", () => {
    expect(sanitizePrayNewsHtml('가<br class="x"/>나<hr style="color:red">다</br>')).toBe("가<br>나<hr>다");
  });
});

describe("sanitizePrayNewsHtml: 링크", () => {
  it("http(s) 링크는 새 창 + noreferrer 로 고정한다", () => {
    expect(sanitizePrayNewsHtml('<a href="https://example.com/a?b=1&c=2" target="_self" onclick="x()">링크</a>')).toBe(
      '<a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noreferrer">링크</a>'
    );
  });

  it.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    " javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "/relative/path",
    ""
  ])("href=%j 인 링크는 여는 태그를 지운다", (href) => {
    const result = sanitizePrayNewsHtml(`<a href="${href}">링크</a>`);
    expect(result).not.toContain("<a");
    expect(result).not.toMatch(/javascript:|vbscript:|data:text/i);
  });

  it("엔티티로 감춘 javascript: 도 막는다", () => {
    const result = sanitizePrayNewsHtml('<a href="java&#115;cript:alert(1)">링크</a>');
    expect(result).not.toContain("<a");
  });
});

describe("sanitizePrayNewsHtml: 이미지", () => {
  it("http(s) 이미지는 지연 로딩·no-referrer·최대 너비를 붙인다", () => {
    expect(sanitizePrayNewsHtml('<img src="https://example.com/a.png" alt="교회 사진" width="300" height="200">')).toBe(
      '<img src="https://example.com/a.png" alt="교회 사진" width="300" height="200" loading="lazy" referrerpolicy="no-referrer" style="max-width: 100%; height: auto">'
    );
  });

  it("base64 이미지(png/jpg/gif/webp)는 허용한다", () => {
    const result = sanitizePrayNewsHtml('<img src="data:image/png;base64,iVBORw0KGgo=">');
    expect(result).toContain('src="data:image/png;base64,iVBORw0KGgo="');
  });

  it.each([
    "javascript:alert(1)",
    "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
    "data:text/html;base64,PHNjcmlwdD4=",
    "/local.png",
    ""
  ])("src=%j 인 이미지는 지운다", (src) => {
    expect(sanitizePrayNewsHtml(`<p>글</p><img src="${src}">`)).toBe("<p>글</p>");
  });

  it("잘못된 width/height 값은 버린다", () => {
    const result = sanitizePrayNewsHtml('<img src="https://example.com/a.png" width="100%" height="expression(alert(1))">');
    expect(result).toContain('width="100%"');
    expect(result).not.toContain("expression");
    expect(result).not.toContain("height=");
  });

  it("alt 안의 따옴표·꺾쇠는 이스케이프한다", () => {
    const result = sanitizePrayNewsHtml(`<img src="https://example.com/a.png" alt='x" onerror="alert(1)'>`);
    expect(result).toContain('alt="x&quot; onerror=&quot;alert(1)"');
    expect(result).not.toMatch(/ onerror="alert/);
  });
});

describe("sanitizePrayNewsHtml: 스타일과 표", () => {
  it("허용한 스타일 속성만 남긴다", () => {
    expect(sanitizePrayNewsHtml('<p style="color: red; position: fixed; font-size: 18px; z-index: 9999">글</p>')).toBe(
      '<p style="color: red; font-size: 18px">글</p>'
    );
  });

  it.each([
    "background: url(https://evil.example/track.png)",
    "width: expression(alert(1))",
    "background: javascript:alert(1)",
    "color: red; behavior: url(x.htc)"
  ])("위험한 스타일 값 %j 은 버린다", (style) => {
    const result = sanitizePrayNewsHtml(`<p style="${style}">글</p>`);
    expect(result).not.toMatch(/url\s*\(|expression|javascript:|behavior/i);
  });

  it("남는 스타일이 없으면 style 속성 자체를 붙이지 않는다", () => {
    expect(sanitizePrayNewsHtml('<p style="position: fixed">글</p>')).toBe("<p>글</p>");
  });

  it("표의 colspan / rowspan 은 한두 자리 숫자만 허용한다", () => {
    expect(sanitizePrayNewsHtml('<table><tr><td colspan="2" rowspan="999">칸</td></tr></table>')).toBe(
      '<table><tr><td colspan="2">칸</td></tr></table>'
    );
  });

  it("title 속성은 이스케이프해서 남긴다", () => {
    expect(sanitizePrayNewsHtml('<span title="a &quot;b&quot; &amp; c" onclick="x()">글</span>')).toBe(
      '<span title="a &quot;b&quot; &amp; c">글</span>'
    );
  });
});

describe("sanitizePrayNewsHtml: 닫히지 않은 태그", () => {
  // '>' 로 닫히지 않은 태그가 원문 그대로 남으면, 서버 렌더링 HTML 에 넣었을 때 뒤따르는 마크업의 '>' 로 닫혀 실행될 수 있다.
  it.each([
    "<p>공지</p><img src=x onerror=alert(1)//",
    "<p>공지</p><script src=//evil.example/x.js",
    "<p>공지</p><a href=javascript:alert(1)"
  ])("끝이 잘린 태그 %j 를 원문 그대로 내보내지 않는다", (html) => {
    const result = sanitizePrayNewsHtml(html);
    expect(result).not.toMatch(/<\s*(img|script|a)\b/i);
  });
});

describe("sanitizePrayNewsHtml: 태그가 아닌 부등호", () => {
  it("끝이 잘린 태그는 글자로 바꿔 남긴다", () => {
    expect(sanitizePrayNewsHtml("<p>공지</p><img src=x onerror=alert(1)//")).toBe("<p>공지</p>&lt;img src=x onerror=alert(1)//");
  });

  it("HTML 안에 섞인 부등호는 글자로 남기고 주변 태그와 글자를 지우지 않는다", () => {
    expect(sanitizePrayNewsHtml("<p>1 < 2 <b>굵게</b> 3 > 2</p>")).toBe("<p>1 &lt; 2 <strong>굵게</strong> 3 > 2</p>");
  });

  it("닫히지 않은 태그 뒤에 다른 태그가 와도 속성이 살아남지 않는다", () => {
    const result = sanitizePrayNewsHtml("<img src=x onerror=alert(1) <p>뒤</p>");
    expect(result).toBe("&lt;img src=x onerror=alert(1) <p>뒤</p>");
  });
});

describe("normalizePrayNewsContentHtml / toPrayNewsDisplayHtml", () => {
  it("부등호가 든 일반 글은 내용을 잃지 않는다", () => {
    expect(normalizePrayNewsContentHtml("1 < 2 그리고 3 > 2")).toBe("1 &lt; 2 그리고 3 &gt; 2");
    expect(getPrayNewsPlainText("1 < 2 그리고 3 > 2")).toBe("1 < 2 그리고 3 > 2");
  });

  it("비어 있거나 공백뿐이면 빈 문자열", () => {
    expect(normalizePrayNewsContentHtml("")).toBe("");
    expect(normalizePrayNewsContentHtml("  \n ")).toBe("");
  });

  it("일반 글은 이스케이프 + 줄바꿈 + 링크 처리한다", () => {
    expect(normalizePrayNewsContentHtml("공지 <중요>\nhttps://example.com")).toBe(
      '공지 &lt;중요&gt;<br><a href="https://example.com/" target="_blank" rel="noreferrer">https://example.com</a>'
    );
  });

  it("HTML 은 정화해서 돌려주고, 표시용 함수도 같은 결과를 낸다", () => {
    const html = '<p onclick="x()">공지</p><script>alert(1)</script>';
    expect(normalizePrayNewsContentHtml(html)).toBe("<p>공지</p>");
    expect(toPrayNewsDisplayHtml(html)).toBe("<p>공지</p>");
  });

  it("이미 정화된 결과를 다시 넣어도 바뀌지 않는다", () => {
    const once = normalizePrayNewsContentHtml('<h1>제목</h1><p style="color: red">본문 <b>강조</b></p><a href="https://example.com">링크</a>');
    expect(normalizePrayNewsContentHtml(once)).toBe(once);
  });
});

describe("getPrayNewsPlainText: 글자 수 계산용 텍스트", () => {
  it("태그를 지우고 블록 태그는 줄바꿈으로 바꾼다", () => {
    expect(getPrayNewsPlainText("<h2>제목</h2><p>첫 문단</p><p>둘째<br>문단</p>")).toBe("제목\n첫 문단\n둘째\n문단");
  });

  it("이미지는 alt 글자로, alt 가 없으면 '이미지'로 센다", () => {
    expect(getPrayNewsPlainText('<img src="https://example.com/a.png" alt="교회 사진">')).toBe("교회 사진");
    expect(getPrayNewsPlainText('<img src="https://example.com/a.png">')).toBe("이미지");
  });

  it("엔티티를 원래 글자로 되돌린다", () => {
    expect(getPrayNewsPlainText("<p>1 &lt; 2 &amp;&nbsp;3</p>")).toBe("1 < 2 & 3");
  });

  it("내용 없는 HTML 은 빈 문자열 (필수 입력 검사에 쓰인다)", () => {
    expect(getPrayNewsPlainText("<p>  </p><div></div>")).toBe("");
    expect(getPrayNewsPlainText("<script>alert(1)</script>")).toBe("");
  });

  it("빈 줄이 3개 이상 이어지면 2개로 줄인다", () => {
    expect(getPrayNewsPlainText("<p>가</p><br><br><br><p>나</p>")).toBe("가\n\n나");
  });
});
