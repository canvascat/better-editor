/**
 * 两端共用的卡片底纹。以 360 × 300 为画幅，调用方按纸宽等比缩放、靠底对齐。
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} skin
 * @param {number} [baseline] 署名或日期进入画面时，在字下留一带薄雾。
 */
export function drawQuoteMotif(ctx: CanvasRenderingContext2D, skin: string, baseline?: number) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  function ink(color: string) {
    if (!baseline) return color;
    const wash = ctx.createLinearGradient(0, baseline - 26, 0, baseline + 22);
    wash.addColorStop(0, color);
    wash.addColorStop(0.32, color + "00");
    wash.addColorStop(0.62, color + "00");
    wash.addColorStop(1, color);
    return wash;
  }
  function dot(x: number, y: number, radius: number, color: string, alpha: number) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  function stroke(alpha: number, width: number) {
    ctx.globalAlpha = alpha;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function hill(alpha: number) {
    ctx.globalAlpha = alpha;
    ctx.lineTo(361, 301);
    ctx.closePath();
    ctx.fill();
  }
  if (skin === "paper") {
    // 朱砂印点、远岫与水面上的细纹。
    dot(246, 229, 5.5, "#B2412B", 0.34);
    ctx.fillStyle = ink("#BA6940");
    ctx.beginPath();
    ctx.moveTo(158, 278);
    ctx.bezierCurveTo(205, 277, 212, 247, 248, 261);
    ctx.bezierCurveTo(277, 267, 300, 226, 320, 242);
    ctx.bezierCurveTo(336, 253, 346, 236, 361, 233);
    ctx.lineTo(361, 278);
    ctx.globalAlpha = 0.09;
    ctx.fill();
    ctx.strokeStyle = ink("#A94D31");
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(138 + i * 21, 290 + i * 3);
      ctx.bezierCurveTo(218, 263 + i * 6, 267, 307 + i * 3, 361, 250 + i * 8);
      stroke(0.23 - i * 0.022, 0.75);
    }
  } else if (skin === "editorial") {
    // 细分栏线收在直角双线里，圆弧沿格线相切。
    ctx.strokeStyle = ink("#005B40");
    ctx.beginPath();
    for (let x = 220; x <= 340; x += 24) {
      ctx.moveTo(x, 292 - (x - 196) / 2);
      ctx.lineTo(x, 300);
    }
    for (let y = 244; y <= 292; y += 24) {
      ctx.moveTo(268 - (y - 244) * 2, y);
      ctx.lineTo(360, y);
    }
    stroke(0.14, 0.6);
    ctx.beginPath();
    ctx.arc(340, 292, 72, Math.PI, 1.5 * Math.PI);
    ctx.moveTo(292, 292);
    ctx.arc(340, 292, 48, Math.PI, 1.5 * Math.PI);
    stroke(0.22, 0.85);
    ctx.lineJoin = "miter";
    for (const offset of [0, 3]) {
      ctx.beginPath();
      ctx.moveTo(196, 292 - offset);
      ctx.lineTo(340 - offset, 292 - offset);
      ctx.lineTo(340 - offset, 220);
      stroke(0.27, 0.8);
    }
  } else if (skin === "midnight") {
    // 弦月用两段曲线合围，不挖空夜色渐变。
    ctx.fillStyle = "#DFEBFF";
    ctx.beginPath();
    ctx.moveTo(267, 220);
    ctx.bezierCurveTo(254, 224, 261, 242, 274, 233);
    ctx.bezierCurveTo(265, 234, 262, 226, 267, 220);
    ctx.globalAlpha = 0.48;
    ctx.fill();
    for (const [x, y, r] of [
      [216, 234, 0.8],
      [241, 223, 0.55],
      [291, 229, 0.9],
      [322, 220, 0.6],
      [344, 232, 0.7],
    ]) {
      dot(x, y, r, "#C7E4FF", 0.38);
    }
    ctx.fillStyle = ink("#86BAE6");
    ctx.strokeStyle = ink("#BADFFF");
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(128 + i * 41, 301);
      ctx.bezierCurveTo(203 + i * 15, 235 + i * 29, 281, 302 - i * 12, 361, 228 + i * 22);
      stroke(0.15, 0.65);
      hill(0.075);
    }
  } else if (skin === "obsidian") {
    // 折线逐层错开，保留炭灰纸面的哑光。
    ctx.strokeStyle = ink("#B5C2CA");
    ctx.lineJoin = "miter";
    for (let i = 0; i < 9; i++) {
      ctx.beginPath();
      ctx.moveTo(141 + 13 * i, 301);
      ctx.lineTo(230 + 5 * i, 250 + 6 * i);
      ctx.lineTo(259 + 3 * i, 261 + 4 * i);
      ctx.lineTo(314 - 2 * i, 220 + 8 * i);
      ctx.lineTo(361, 244 + 5 * i);
      stroke(0.24 - i * 0.014, 0.7);
    }
  } else if (skin === "dusk") {
    dot(241, 229, 7.5, "#E5AC68", 0.36);
    ctx.fillStyle = ink("#D2A471");
    ctx.beginPath();
    ctx.moveTo(120, 301);
    ctx.bezierCurveTo(208, 268, 213, 242, 261, 261);
    ctx.bezierCurveTo(296, 272, 308, 238, 361, 233);
    hill(0.105);
    ctx.beginPath();
    ctx.moveTo(181, 301);
    ctx.bezierCurveTo(240, 278, 291, 297, 361, 245);
    hill(0.15);
    ctx.strokeStyle = ink("#E7BD86");
    for (const [x, y, h] of [
      [297, 285, 25],
      [314, 277, 46],
      [330, 269, 32],
    ]) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 1, y - h * 0.4, x - 2, y - h);
      for (let n = 1; n <= 5; n++) {
        const top = y - h + n * h * 0.13;
        const span = h * (0.055 + n * 0.032);
        ctx.moveTo(x - 1 - span, top + 2);
        ctx.quadraticCurveTo(x - 1, top, x - 2, top - 3);
        ctx.quadraticCurveTo(x, top + 1, x + span, top + 3);
      }
      stroke(0.31, 1.1);
    }
  } else {
    // 青瓷的三重山脊由远及近，山肩保留原稿的起伏和留白。
    dot(238, 228, 7.5, "#578BC6", 0.38);
    ctx.fillStyle = ink("#326EAF");
    ctx.beginPath();
    ctx.moveTo(122, 301);
    ctx.bezierCurveTo(166, 264, 182, 277, 217, 257);
    ctx.bezierCurveTo(245, 241, 246, 254, 274, 229);
    ctx.bezierCurveTo(285, 217, 303, 245, 320, 237);
    ctx.bezierCurveTo(338, 232, 345, 222, 361, 219);
    hill(0.085);
    ctx.beginPath();
    ctx.moveTo(150, 301);
    ctx.bezierCurveTo(211, 283, 222, 258, 252, 270);
    ctx.bezierCurveTo(287, 281, 311, 210, 361, 254);
    hill(0.105);
    ctx.beginPath();
    ctx.moveTo(190, 301);
    ctx.bezierCurveTo(222, 282, 251, 301, 281, 271);
    ctx.bezierCurveTo(304, 251, 312, 282, 339, 258);
    ctx.lineTo(361, 245);
    hill(0.13);
  }
  ctx.restore();
}
