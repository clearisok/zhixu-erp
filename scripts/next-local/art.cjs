/* eslint-disable @typescript-eslint/no-require-imports -- Node CJS bootstrap loads TypeScript through tsx. */
const sharp = require("sharp");
module.exports = async function (i) {
  const path = [
    "M85 54L133 35Q160 72 187 35L235 54L285 139L231 167L216 138L222 315Q160 330 98 315L104 138L89 167L35 139Z",
    "M108 41H212L230 114L265 332L183 338L160 151L137 338L55 332L90 114Z",
    "M102 55H218L225 115Q230 135 284 283Q160 352 36 283Q90 135 95 115Z",
    "M90 52L128 34Q160 95 192 34L230 52L265 129L218 148L203 130L211 163L276 329Q160 357 44 329L109 163L117 130L102 148L55 129Z",
    "M108 43L137 32Q160 57 183 32L212 43L240 67L281 295L233 303L207 161L211 318L109 318L113 161L87 303L39 295L80 67Z",
  ][i];
  const detail = [
    "M124 39Q160 96 196 39M98 301Q160 316 222 301M44 126L94 150M276 126L226 150M107 52L105 133M213 52L215 133",
    "M104 65H216M160 65V152M104 70Q124 96 91 109M216 70Q196 96 229 109M87 318L139 323M233 318L181 323M128 69L85 330M192 69L235 330",
    "M99 85H221M96 111H224M47 265Q160 332 273 265M120 113L86 303M147 113L135 310M174 113L185 310M200 113L234 303",
    "M109 163H211M112 150H208M128 164L96 330M191 164L224 330M116 129L115 47M204 129L205 47M44 315Q160 345 276 315",
    "M160 59V320M108 43L131 91L160 59L189 91L212 43M111 295H209M41 277L90 285M230 285L279 277M115 201H145V248H115M205 201H175V248H205",
  ][i];
  return sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="570" viewBox="0 0 320 380">
<defs><linearGradient id="tone"><stop stop-color="#fff" stop-opacity=".22"/><stop offset=".17" stop-opacity=".11"/><stop offset=".56" stop-color="#fff" stop-opacity=".13"/><stop offset="1" stop-opacity=".17"/></linearGradient><pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M0 0V20M0 0H20" stroke="white" stroke-opacity=".46" stroke-width="3"/></pattern></defs>
<rect width="320" height="380" fill="#f4f3ee"/><path d="${path}" fill="${["#427467", "#605b52", "#344566", "#a64443", "#c09563"][i]}" stroke="#263839" stroke-width="1.5"/><path d="${path}" fill="url(#tone)"/>${i === 1 ? '<path d="' + path + '" fill="url(#grid)"/>' : ""}
<path d="${detail}" fill="none" stroke="#f7ede1" stroke-width="2" opacity=".72"/></svg>`),
  )
    .png()
    .toBuffer();
};
