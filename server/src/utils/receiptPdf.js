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

/**
 * Generate a printable, mobile-friendly PDF tax invoice / receipt buffer using PDFKit.
 * Uses only exact server-stored Decimal values and snapshots.
 */
export function buildReceiptPdfBuffer({ bill, restaurant }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 44,
      bufferPages: true,
      info: {
        Title: `Receipt ${bill.billNumber} - ${restaurant.restaurantName}`,
        Author: restaurant.restaurantName,
      },
    });

    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width;
    const contentWidth = pageWidth - 88;
    const leftX = 44;

    // Header
    doc.rect(0, 0, pageWidth, 100).fill('#78350f');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(22).text(restaurant.restaurantName, leftX, 26, { width: contentWidth });
    doc.font('Helvetica').fontSize(9.5).fillColor('#fef3c7').text(restaurant.address, leftX, 54, { width: contentWidth });

    const taxIds = [];
    if (restaurant.gstin) taxIds.push(`GSTIN: ${restaurant.gstin} (DEMO)`);
    if (restaurant.fssaiNumber) taxIds.push(`FSSAI: ${restaurant.fssaiNumber} (DEMO)`);
    if (taxIds.length > 0) {
      doc.fontSize(8.5).text(taxIds.join('   |   '), leftX, 78, { width: contentWidth });
    }

    // Invoice metadata strip
    let y = 120;
    doc.fillColor('#1c1917').font('Helvetica-Bold').fontSize(14).text('TAX INVOICE / RECEIPT', leftX, y);
    const statusLabel = bill.status === 'PAID' ? 'PAID' : bill.status;
    doc
      .fillColor(bill.status === 'PAID' ? '#065f46' : '#b45309')
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(`Status: ${statusLabel}`, leftX, y + 2, { width: contentWidth, align: 'right' });

    y += 28;
    doc.strokeColor('#d6d3d1').lineWidth(1).moveTo(leftX, y).lineTo(leftX + contentWidth, y).stroke();
    y += 12;

    doc.fillColor('#44403c').font('Helvetica').fontSize(9.5);
    doc.text(`Bill Number: ${bill.billNumber}`, leftX, y);
    doc.text(`Date (IST): ${formatIst(bill.createdAt)}`, leftX + 260, y, { width: contentWidth - 260, align: 'right' });
    y += 16;
    doc.text(`Table: Table ${bill.tableNumber}`, leftX, y);
    doc.text(`Guest: ${bill.guestName || 'Walk-in Guest'}`, leftX + 260, y, { width: contentWidth - 260, align: 'right' });
    y += 20;

    // Item Table Header
    doc.rect(leftX, y, contentWidth, 24).fill('#f5f5f4');
    doc.fillColor('#1c1917').font('Helvetica-Bold').fontSize(9.5);
    doc.text('Dish / Item', leftX + 8, y + 7, { width: 250 });
    doc.text('Qty', leftX + 260, y + 7, { width: 45, align: 'right' });
    doc.text('Unit Price', leftX + 310, y + 7, { width: 90, align: 'right' });
    doc.text('Total', leftX + 405, y + 7, { width: contentWidth - 413, align: 'right' });
    y += 28;

    // Items
    doc.font('Helvetica').fontSize(9.5).fillColor('#292524');
    for (const item of bill.items) {
      if (y > doc.page.height - 190) {
        doc.addPage();
        y = 50;
      }
      doc.text(item.name, leftX + 8, y, { width: 250 });
      doc.text(String(item.quantity), leftX + 260, y, { width: 45, align: 'right' });
      doc.text(money(item.unitPrice), leftX + 310, y, { width: 90, align: 'right' });
      doc.text(money(item.lineTotal), leftX + 405, y, { width: contentWidth - 413, align: 'right' });
      y += 20;
      doc.strokeColor('#e7e5e4').lineWidth(0.5).moveTo(leftX, y - 4).lineTo(leftX + contentWidth, y - 4).stroke();
    }

    y += 10;

    // Totals box
    const labelX = leftX + 250;
    const valX = leftX + 390;
    const valW = contentWidth - 398;

    const addTotalRow = (label, value, bold = false, color = '#292524') => {
      doc.fillColor(color).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 11.5 : 9.5);
      doc.text(label, labelX, y, { width: 135, align: 'right' });
      doc.text(value, valX, y, { width: valW, align: 'right' });
      y += bold ? 20 : 16;
    };

    addTotalRow('Subtotal:', money(bill.subtotal));
    if (Number(bill.discount) > 0) {
      addTotalRow('Discount:', `- ${money(bill.discount)}`, false, '#b91c1c');
      if (bill.discountReason) {
        doc.fillColor('#78716c').font('Helvetica-Oblique').fontSize(8).text(
          `Discount reason: ${bill.discountReason}`,
          leftX + 8,
          y - 14,
          { width: 235 }
        );
      }
    }
    if (Number(bill.serviceCharge) > 0) {
      addTotalRow('Service Charge (Accepted):', money(bill.serviceCharge));
    }

    const halfGst = (Number(bill.gstRate || 5) / 2).toFixed(2).replace(/\.00$/, '.0').replace(/(\.\d)0$/, '$1');
    addTotalRow(`CGST (${halfGst}%):`, money(bill.cgst));
    addTotalRow(`SGST (${halfGst}%):`, money(bill.sgst));

    doc.strokeColor('#78350f').lineWidth(1.2).moveTo(labelX, y).lineTo(leftX + contentWidth, y).stroke();
    y += 8;
    addTotalRow('GRAND TOTAL:', money(bill.total), true, '#78350f');

    // Payment Details Section
    y += 12;
    doc.rect(leftX, y, contentWidth, 74).fill('#fafaf9').strokeColor('#e7e5e4').lineWidth(1).stroke();
    doc.fillColor('#1c1917').font('Helvetica-Bold').fontSize(10).text('Payment Details', leftX + 12, y + 10);
    doc.font('Helvetica').fontSize(9).fillColor('#44403c');

    const payment = bill.payments?.[0];
    if (payment) {
      doc.text(`Method: ${payment.method}`, leftX + 12, y + 28);
      doc.text(`Reference: ${payment.referenceNumber || `PAY-${payment.id}`}`, leftX + 200, y + 28);
      doc.text(`Amount Received: ${money(payment.amountReceived || payment.amount)}`, leftX + 12, y + 44);
      doc.text(`Change Returned: ${money(payment.changeReturned || 0)}`, leftX + 200, y + 44);
      doc.text(`Paid At (IST): ${formatIst(payment.createdAt)}`, leftX + 12, y + 58);
    } else {
      doc.text('Payment pending (Cash only).', leftX + 12, y + 32);
    }

    // Disclaimer & Thank You
    y += 98;
    doc.fillColor('#78716c').font('Helvetica').fontSize(8.5).text(
      `Tax note: GST (${Number(bill.gstRate || 5).toFixed(2)}%) is split equally into CGST and SGST. Service charge is optional and applied only with explicit guest consent.`,
      leftX,
      y,
      { width: contentWidth, align: 'center' }
    );
    y += 18;
    doc.fillColor('#44403c').font('Helvetica-Bold').fontSize(10).text(
      `Thank you for dining at ${restaurant.restaurantName}!`,
      leftX,
      y,
      { width: contentWidth, align: 'center' }
    );

    // Page numbers
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#a8a29e')
        .text(
          `Page ${i + 1} of ${range.count}  ·  ${bill.billNumber}`,
          leftX,
          doc.page.height - 30,
          { width: contentWidth, align: 'center' }
        );
    }

    doc.end();
  });
}

