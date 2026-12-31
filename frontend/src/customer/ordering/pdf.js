// Render Unicode with the browser's own shaping and fallback fonts.
// Each fixed-size canvas becomes a JPEG XObject on a separate PDF page.
export async function receiptPdf(text, logo) {
  await document.fonts.ready
  const canvas = document.createElement('canvas')
  canvas.width = 1000
  canvas.height = 1414
  const ctx = canvas.getContext('2d'),
    pages = []
  let y
  function start() {
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 1000, 1414)
    ctx.fillStyle = '#123c34'
    ctx.font = '30px sans-serif'
    y = 74
  }
  function finish() {
    pages.push(atob(canvas.toDataURL('image/jpeg', 0.94).split(',')[1]))
  }
  start()
  if (logo) {
    const image = new Image()
    image.src = logo
    try {
      await image.decode()
      ctx.drawImage(image, 55, 40, 114, 114)
      y = 210
    } catch {}
  }
  function line(s) {
    if (y > 1350) {
      finish()
      start()
    }
    ctx.fillText(s, 55, y)
    y += 48
  }
  for (const block of text.split('\n')) {
    let row = ''
    for (const word of block.split(/(\s+)/)) {
      if (ctx.measureText(row + word).width > 880 && row) {
        line(row)
        row = ''
      }
      for (const char of word) {
        if (ctx.measureText(row + char).width > 880) {
          line(row)
          row = ''
        }
        row += char
      }
    }
    if (row) line(row)
  }
  finish()
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' +
      pages.length +
      ' /Kids [' +
      pages.map((_, i) => 3 + i * 3 + ' 0 R').join(' ') +
      '] >>',
  ]
  for (const image of pages) {
    const id = objects.length + 1,
      ops = 'q 595 0 0 842 0 0 cm /Im Do Q'
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im ' +
        (id + 1) +
        ' 0 R >> >> /Contents ' +
        (id + 2) +
        ' 0 R >>',
      '<< /Type /XObject /Subtype /Image /Width 1000 /Height 1414 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' +
        image.length +
        ' >>\nstream\n' +
        image +
        '\nendstream',
      '<< /Length ' + ops.length + ' >>\nstream\n' + ops + '\nendstream',
    )
  }
  let pdf = '%PDF-1.4\n',
    xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n'
  objects.forEach((obj, i) => {
    xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n'
    pdf += i + 1 + ' 0 obj\n' + obj + '\nendobj\n'
  })
  pdf +=
    xref +
    'trailer\n<< /Size ' +
    (objects.length + 1) +
    ' /Root 1 0 R >>\nstartxref\n' +
    pdf.length +
    '\n%%EOF'
  return new File(
    [Uint8Array.from(pdf, (x) => x.charCodeAt(0))],
    'receipt.pdf',
    { type: 'application/pdf' },
  )
}
