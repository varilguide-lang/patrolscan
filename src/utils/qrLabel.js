import QRCode from 'qrcode'

// A6 portrait at 300 dpi; scales cleanly to A5 or A4 when printed "fit to page"
const WIDTH = 1240
const HEIGHT = 1748
const QR_AREA = 1160
const FONT = 'Arial, Helvetica, sans-serif'

function wrap(ctx, text, maxWidth) {
  const lines = ['']
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const line = lines[lines.length - 1]
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width <= maxWidth) {
      lines[lines.length - 1] = next
      continue
    }
    if (line) lines.push('')
    // Break a single word that is wider than the label
    for (const char of word) {
      const current = lines[lines.length - 1]
      if (ctx.measureText(current + char).width > maxWidth) lines.push(char)
      else lines[lines.length - 1] = current + char
    }
  }
  return lines
}

// Largest size at which the text fits the given number of lines
function fit(ctx, text, { size, min, weight, maxLines }) {
  for (let px = size; ; px -= 4) {
    ctx.font = `${weight} ${px}px ${FONT}`
    const lines = wrap(ctx, text, WIDTH - 120)
    if (lines.length <= maxLines || px <= min) return { px, lines: lines.slice(0, maxLines) }
  }
}

export async function createQrLabel(checkpoint) {
  // Same content as before, so codes already printed keep working
  const content = JSON.stringify({ type: 'patrol-checkpoint', id: checkpoint.id })
  // Level Q still reads with about a quarter of the code scuffed or dirty
  const options = { errorCorrectionLevel: 'Q', margin: 4 }
  const modules = QRCode.create(content, options).modules.size + options.margin * 2
  const qr = document.createElement('canvas')
  // Whole pixels per square keep the edges sharp
  await QRCode.toCanvas(qr, content, {
    ...options,
    scale: Math.floor(QR_AREA / modules),
    color: { dark: '#000000', light: '#ffffff' },
  })

  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  ctx.drawImage(qr, Math.round((WIDTH - qr.width) / 2), 40)

  ctx.fillStyle = '#000000'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  let y = 40 + qr.height + 20

  const write = (text, style, gap) => {
    const { px, lines } = fit(ctx, text, style)
    for (const line of lines) {
      ctx.fillText(line, WIDTH / 2, y)
      y += px * 1.15
    }
    y += gap
  }

  write(checkpoint.name, { size: 110, min: 60, weight: 700, maxLines: 2 }, 16)
  if (checkpoint.location) {
    write(checkpoint.location, { size: 52, min: 40, weight: 400, maxLines: 2 }, 16)
  }
  write(`PatrolScan checkpoint · ${checkpoint.id}`, { size: 34, min: 24, weight: 400, maxLines: 1 }, 0)

  return canvas.toDataURL('image/png')
}

export function qrLabelFileName(checkpoint) {
  const name = String(checkpoint.name).trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
  return `checkpoint-${name || checkpoint.id}.png`
}
