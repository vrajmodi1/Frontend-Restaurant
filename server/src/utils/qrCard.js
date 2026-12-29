import JSZip from 'jszip';
import QRCode from 'qrcode';

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Generate a crisp standalone printable SVG QR card for a single dining table.
 * Includes restaurant name, table number, optional label, seats, and instructions.
 */
export async function buildPrintableQrSvg({
  restaurantName,
  tableNumber,
  label,
  seats,
  qrUrl,
}) {
  const innerSvg = await QRCode.toString(qrUrl, {
    type: 'svg',
    margin: 1,
    width: 260,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#1c1917',
      light: '#ffffff',
    },
  });

  // Extract viewBox & inner SVG elements cleanly
  const viewBoxMatch = innerSvg.match(/viewBox="([^"]+)"/);
  const viewBox = viewBoxMatch ? viewBoxMatch[1] : '0 0 33 33';
  const body = innerSvg
    .replace(/^<svg[^>]*>/i, '')
    .replace(/<\/svg>\s*$/i, '');

  const subtitle = label ? `${label} · ${seats} seats` : `${seats} seats`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="420" height="540" viewBox="0 0 420 540">
  <rect x="0" y="0" width="420" height="540" rx="24" fill="#fffbeb" stroke="#d97706" stroke-width="4"/>
  <rect x="20" y="20" width="380" height="500" rx="18" fill="#ffffff" stroke="#e7e5e4" stroke-width="1.5"/>
  <rect x="20" y="20" width="380" height="96" rx="18" fill="#b45309"/>
  <rect x="20" y="90" width="380" height="26" fill="#b45309"/>
  <text x="210" y="64" text-anchor="middle" font-family="Georgia, serif" font-size="26" font-weight="700" fill="#ffffff">${escapeXml(restaurantName)}</text>
  <text x="210" y="92" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" letter-spacing="1.5" fill="#fef3c7">DINE-IN TABLE QR</text>
  <text x="210" y="160" text-anchor="middle" font-family="Arial, sans-serif" font-size="36" font-weight="700" fill="#1c1917">Table ${escapeXml(tableNumber)}</text>
  <text x="210" y="186" text-anchor="middle" font-family="Arial, sans-serif" font-size="14" fill="#57534e">${escapeXml(subtitle)}</text>
  <rect x="76" y="208" width="268" height="268" rx="14" fill="#ffffff" stroke="#e7e5e4" stroke-width="1.5"/>
  <svg x="86" y="218" width="248" height="248" viewBox="${escapeXml(viewBox)}">
    ${body}
  </svg>
  <text x="210" y="502" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" font-weight="600" fill="#78350f">Scan with your phone camera to check in</text>
</svg>
`;
}

/**
 * Generate a data URL preview for displaying QR code inside the staff UI.
 */
export async function buildQrPreviewDataUrl(qrUrl) {
  return QRCode.toDataURL(qrUrl, {
    width: 280,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#1c1917', light: '#ffffff' },
  });
}

/**
 * Build a ZIP archive containing individual printable SVG cards for every active table
 * plus a ready-to-print HTML sheet (`print-all.html`).
 */
export async function buildAllQrZipBuffer(cards) {
  const zip = new JSZip();
  const htmlCards = [];

  for (const card of cards) {
    const svg = await buildPrintableQrSvg(card);
    const filename = `table-${String(card.tableNumber).padStart(2, '0')}-qr.svg`;
    zip.file(filename, svg);
    htmlCards.push(`<div class="card"><img src="${filename}" alt="Table ${escapeXml(card.tableNumber)} QR" /></div>`);
  }

  const printHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Spice Courtyard — Printable Table QR Codes</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 24px; background: #fafaf9; color: #1c1917; }
    h1 { text-align: center; margin-bottom: 8px; }
    p { text-align: center; color: #57534e; margin-top: 0; margin-bottom: 24px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 20px; }
    .card img { width: 100%; height: auto; display: block; border-radius: 14px; }
    @media print {
      body { margin: 8px; background: #fff; }
      .grid { grid-template-columns: repeat(2, 1fr); gap: 16px; }
      .card { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <h1>${escapeXml(cards[0]?.restaurantName || 'Spice Courtyard')} — Table QR Codes</h1>
  <p>Open in browser and press Ctrl+P / Cmd+P to print.</p>
  <div class="grid">
    ${htmlCards.join('\n    ')}
  </div>
</body>
</html>`;

  zip.file('print-all.html', printHtml);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

