import PDFDocument from 'pdfkit';

function money(val) {
  return `INR ${Number(val || 0).toFixed(2)}`;
}

function formatIst(dateVal) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
    hour12: true,
  }).format(new Date(dateVal));
}

function createDoc(title, restaurantName) {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 42,
    bufferPages: true,
    info: { Title: `${title} - ${restaurantName}`, Author: restaurantName },
  });
  const chunks = [];
  const promise = new Promise((resolve, reject) => {
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  return { doc, promise };
}

function drawHeader(doc, { restaurant, title, periodLabel }) {
  const w = doc.page.width;
  const cw = w - 84;
  doc.rect(0, 0, w, 92).fill('#78350f');
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(19).text(restaurant.restaurantName, 42, 22, { width: cw });
  doc.fillColor('#fef3c7').font('Helvetica-Bold').fontSize(12).text(title, 42, 48, { width: cw });
  doc.fillColor('#fde68a').font('Helvetica').fontSize(8.5).text(
    `Period: ${periodLabel}   |   Generated (IST): ${formatIst(new Date())}`,
    42,
    69,
    { width: cw }
  );
  return 112;
}

function addPageNumbers(doc, title) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#a8a29e')
      .text(
        `Page ${i + 1} of ${range.count}  ·  ${title}`,
        42,
        doc.page.height - 28,
        { width: doc.page.width - 84, align: 'center' }
      );
  }
}

function ensureSpace(doc, y, needed, restaurant, title, periodLabel) {
  if (y + needed > doc.page.height - 48) {
    doc.addPage();
    return drawHeader(doc, { restaurant, title, periodLabel });
  }
  return y;
}

function drawTable(doc, startY, columns, rows, ctx) {
  const leftX = 42;
  const totalW = doc.page.width - 84;
  let y = startY;

  const drawHead = () => {
    doc.rect(leftX, y, totalW, 22).fill('#f5f5f4');
    let cx = leftX;
    doc.fillColor('#1c1917').font('Helvetica-Bold').fontSize(8.5);
    for (const col of columns) {
      doc.text(col.label, cx + 5, y + 7, { width: col.width - 10, align: col.align || 'left' });
      cx += col.width;
    }
    y += 26;
  };

  y = ensureSpace(doc, y, 48, ctx.restaurant, ctx.title, ctx.periodLabel);
  drawHead();

  if (rows.length === 0) {
    doc.fillColor('#78716c').font('Helvetica-Oblique').fontSize(9).text('No data available for the selected period.', leftX + 6, y + 4);
    return y + 24;
  }

  doc.font('Helvetica').fontSize(8.5).fillColor('#292524');
  for (const row of rows) {
    if (y + 22 > doc.page.height - 48) {
      doc.addPage();
      y = drawHeader(doc, ctx);
      drawHead();
      doc.font('Helvetica').fontSize(8.5).fillColor('#292524');
    }
    let cx = leftX;
    for (const col of columns) {
      doc.text(String(row[col.key] ?? '—'), cx + 5, y, { width: col.width - 10, align: col.align || 'left' });
      cx += col.width;
    }
    y += 18;
    doc.strokeColor('#e7e5e4').lineWidth(0.5).moveTo(leftX, y - 3).lineTo(leftX + totalW, y - 3).stroke();
  }
  return y + 10;
}

function drawSummaryBox(doc, y, items) {
  const leftX = 42;
  const totalW = doc.page.width - 84;
  const cellW = totalW / Math.min(items.length, 4);
  doc.rect(leftX, y, totalW, 50).fill('#fafaf9').strokeColor('#e7e5e4').lineWidth(1).stroke();
  items.slice(0, 4).forEach((it, idx) => {
    const x = leftX + idx * cellW + 10;
    doc.fillColor('#78716c').font('Helvetica').fontSize(8).text(it.label, x, y + 10, { width: cellW - 16 });
    doc.fillColor('#1c1917').font('Helvetica-Bold').fontSize(11).text(String(it.value), x, y + 24, { width: cellW - 16 });
  });
  return y + 66;
}

export async function buildOwnerReportPdf({ type, data, restaurant }) {
  const periodLabel = `${data.range.startDate} to ${data.range.endDate} (${data.range.label})`;
  const titleMap = {
    revenue: 'Revenue Report (Paid Bills Only)',
    'monthly-sales': 'Monthly Sales Report',
    dishes: 'Best & Worst Performing Dishes Report',
    'busy-hours': 'Busy Hours & Day-of-Week Report',
    'waiter-performance': 'Waiter Performance Report',
    feedback: 'Customer Feedback Report',
  };
  const title = titleMap[type] || 'Business Report';
  const ctx = { restaurant, title, periodLabel };
  const { doc, promise } = createDoc(title, restaurant.restaurantName);
  let y = drawHeader(doc, ctx);

  if (type === 'revenue') {
    const s = data.summary;
    y = drawSummaryBox(doc, y, [
      { label: 'Total Paid Revenue', value: money(s.totalRevenue.current) },
      { label: 'Previous Period', value: money(s.totalRevenue.previous) },
      { label: 'Paid Bills', value: s.paidBillsCount.current },
      { label: 'Avg Bill Value', value: money(s.avgBillValue.current) },
    ]);
    doc.fillColor('#44403c').font('Helvetica').fontSize(8.5).text(
      `Revenue change vs previous period: ${money(s.totalRevenue.delta)} (${s.totalRevenue.percentChange === null ? 'N/A — no previous baseline' : `${s.totalRevenue.percentChange}%`}). Cancelled and pending bills are excluded.`,
      42,
      y
    );
    y += 20;
    y = drawTable(
      doc,
      y,
      [
        { key: 'month', label: 'Month', width: 115 },
        { key: 'paidBills', label: 'Paid Bills', width: 85, align: 'right' },
        { key: 'cgst', label: 'CGST', width: 95, align: 'right' },
        { key: 'sgst', label: 'SGST', width: 95, align: 'right' },
        { key: 'revenue', label: 'Revenue', width: 121, align: 'right' },
      ],
      data.monthly.map((m) => ({
        month: m.label,
        paidBills: m.paidBills,
        cgst: money(m.cgst),
        sgst: money(m.sgst),
        revenue: money(m.revenue),
      })),
      ctx
    );
  } else if (type === 'monthly-sales') {
    const s = data.summary;
    y = drawSummaryBox(doc, y, [
      { label: 'Total Paid Revenue', value: money(s.totalRevenue.current) },
      { label: 'Paid Bills', value: s.paidBillsCount.current },
      { label: 'Total Orders', value: s.totalOrders.current },
      { label: 'Avg Bill Value', value: money(s.avgBillValue.current) },
    ]);
    y = drawTable(
      doc,
      y,
      [
        { key: 'label', label: 'Month', width: 95 },
        { key: 'paidBills', label: 'Bills', width: 55, align: 'right' },
        { key: 'avgBill', label: 'Avg Bill', width: 88, align: 'right' },
        { key: 'discount', label: 'Discount', width: 82, align: 'right' },
        { key: 'tax', label: 'GST (C+S)', width: 85, align: 'right' },
        { key: 'revenue', label: 'Revenue', width: 106, align: 'right' },
      ],
      data.monthly.map((m) => ({
        label: m.label,
        paidBills: m.paidBills,
        avgBill: money(m.avgBillValue),
        discount: money(m.discount),
        tax: money(Number(m.cgst) + Number(m.sgst)),
        revenue: money(m.revenue),
      })),
      ctx
    );
  } else if (type === 'dishes') {
    doc.fillColor('#1c1917').font('Helvetica-Bold').fontSize(11).text('Best-Selling Dishes', 42, y);
    y += 18;
    y = drawTable(
      doc,
      y,
      [
        { key: 'name', label: 'Dish Name', width: 220 },
        { key: 'orderCount', label: 'Orders', width: 80, align: 'right' },
        { key: 'quantitySold', label: 'Qty Sold', width: 85, align: 'right' },
        { key: 'revenue', label: 'Revenue', width: 126, align: 'right' },
      ],
      data.bestDishes.map((d) => ({ ...d, revenue: money(d.revenue) })),
      ctx
    );
    y = ensureSpace(doc, y + 10, 80, restaurant, title, periodLabel);
    doc.fillColor('#1c1917').font('Helvetica-Bold').fontSize(11).text('Lowest-Selling Dishes', 42, y);
    y += 18;
    y = drawTable(
      doc,
      y,
      [
        { key: 'name', label: 'Dish Name', width: 220 },
        { key: 'orderCount', label: 'Orders', width: 80, align: 'right' },
        { key: 'quantitySold', label: 'Qty Sold', width: 85, align: 'right' },
        { key: 'revenue', label: 'Revenue', width: 126, align: 'right' },
      ],
      data.worstDishes.map((d) => ({ ...d, revenue: money(d.revenue) })),
      ctx
    );
  } else if (type === 'busy-hours') {
    y = drawSummaryBox(doc, y, [
      { label: 'Busiest Hour (IST)', value: data.busiestHour?.label || '—' },
      { label: 'Orders at Peak Hour', value: data.busiestHour?.orders ?? 0 },
      { label: 'Busiest Day', value: data.busiestDay?.day || '—' },
      { label: 'Orders on Peak Day', value: data.busiestDay?.orders ?? 0 },
    ]);
    doc.fillColor('#1c1917').font('Helvetica-Bold').fontSize(10.5).text('Hourly Distribution (Asia/Kolkata)', 42, y);
    y += 16;
    y = drawTable(
      doc,
      y,
      [
        { key: 'label', label: 'Hour (IST)', width: 150 },
        { key: 'orders', label: 'Orders', width: 150, align: 'right' },
        { key: 'revenue', label: 'Paid Revenue', width: 211, align: 'right' },
      ],
      data.busyHours.map((h) => ({ ...h, revenue: money(h.revenue) })),
      ctx
    );
  } else if (type === 'waiter-performance') {
    doc.fillColor('#78716c').font('Helvetica-Oblique').fontSize(8.2).text(
      'Note: Average service time is calculated strictly from orders containing both ready_at and served_at timestamps. Historical records without those timestamps show "N/A".',
      42,
      y,
      { width: doc.page.width - 84 }
    );
    y += 24;
    y = drawTable(
      doc,
      y,
      [
        { key: 'name', label: 'Waiter Name', width: 150 },
        { key: 'sessionsCount', label: 'Sessions', width: 65, align: 'right' },
        { key: 'servedOrders', label: 'Served', width: 65, align: 'right' },
        { key: 'avgService', label: 'Avg Service', width: 95, align: 'right' },
        { key: 'paidRevenue', label: 'Paid Revenue', width: 136, align: 'right' },
      ],
      data.waiterPerformance.map((w) => ({
        name: w.name,
        sessionsCount: w.sessionsCount,
        servedOrders: w.servedOrders,
        avgService: w.avgServiceMinutes !== null ? `${w.avgServiceMinutes} min (${w.timedOrdersCount})` : 'N/A',
        paidRevenue: money(w.paidRevenue),
      })),
      ctx
    );
  } else if (type === 'feedback') {
    y = drawSummaryBox(doc, y, [
      { label: 'Total Feedback', value: data.feedbackSummary.totalCount },
      { label: 'Average Rating', value: `${data.feedbackSummary.averageRating} / 5` },
      { label: '5-Star Reviews', value: data.feedbackSummary.ratingDistribution[5] || 0 },
      { label: '1–2 Star Reviews', value: (data.feedbackSummary.ratingDistribution[1] || 0) + (data.feedbackSummary.ratingDistribution[2] || 0) },
    ]);
    y = drawTable(
      doc,
      y,
      [
        { key: 'date', label: 'Date (IST)', width: 88 },
        { key: 'table', label: 'Table', width: 52 },
        { key: 'rating', label: 'Rating', width: 52, align: 'right' },
        { key: 'comment', label: 'Comment', width: 319 },
      ],
      data.feedbackItems.map((f) => ({
        date: formatIst(f.createdAt).slice(0, 12),
        table: f.tableNumber ? `T${f.tableNumber}` : '—',
        rating: `${f.rating}/5`,
        comment: f.comment || '(No written comment)',
      })),
      ctx
    );
  }

  addPageNumbers(doc, title);
  doc.end();
  return promise;
}

