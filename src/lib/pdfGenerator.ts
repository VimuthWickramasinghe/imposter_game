import jsPDF from 'jspdf';
import QRCode from 'qrcode';
import type { GeneratedTeam } from '@/store/gameStore';

/**
 * Generates an A4 PDF with cut-out team login slips and triggers an immediate download.
 * Features:
 * - Borderless Full A4 Sheet (210mm x 297mm): exactly 8 slips (2 columns x 4 rows).
 * - Only 4 straight cuts across the entire page (1 vertical, 3 horizontal) to separate all slips.
 * - Printed cards with elegant rounded corners on each paper slip (border, header, auth box, URL container).
 * - High-visibility scannable QR Code linking directly to https://imposters.keyblocks.org.
 * - Dedicated Auth Box with "TEAM NUMBER" (number only, no "Table") and "4-LETTER CODE" (no numbering prefixes).
 * - "Imposter Game - Team X" title and "TEAM SLIP" header banner (no "IEEE", no "OFFICIAL").
 * - High-contrast Black & White monochrome styling with zero wasted white space.
 */
export async function downloadTeamSlipsPdf(
  teams: GeneratedTeam[],
  loginUrlOverride?: string
) {
  if (!teams.length || teams.some(team => !/^[A-Z]{4}$/.test(team.teamCode))) {
    throw new Error('Every team needs a complete 4-letter code before printing slips.');
  }

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const cols = 2;
  const rows = 4;
  const slipsPerPage = cols * rows; // 8 slips per A4 page

  // Borderless edge-to-edge layout utilizing the 100% full A4 sheet
  const cellWidth = pageWidth / cols; // exactly 105mm
  const cellHeight = pageHeight / rows; // exactly 74.25mm

  const resolvedLoginUrl = (
    loginUrlOverride ||
    process.env.NEXT_PUBLIC_LOGIN_URL ||
    (typeof window !== 'undefined' ? window.location.origin : '')
  ).trim();

  // Strict domain: imposters.keyblocks.org
  const displayUrl = (resolvedLoginUrl && !resolvedLoginUrl.includes('localhost'))
    ? resolvedLoginUrl
    : 'https://imposters.keyblocks.org';

  // Generate crisp QR code data URL for the website portal
  const qrDataUrl = await QRCode.toDataURL(displayUrl, {
    margin: 1,
    width: 260,
    errorCorrectionLevel: 'M',
  });

  const totalPages = Math.ceil(teams.length / slipsPerPage);

  for (let page = 0; page < totalPages; page++) {
    if (page > 0) {
      doc.addPage();
    }

    const pageTeams = teams.slice(page * slipsPerPage, (page + 1) * slipsPerPage);

    // ─── 1. STRAIGHT 4-CUT BORDERLESS TRACES ──────────────────────────────────
    // 4 straight cuts across the entire sheet separate all 8 slips effortlessly:
    // - Cut 1: Vertical slice down center (x = 105mm)
    // - Cut 2, 3, 4: Horizontal slices across (y = 74.25mm, 148.5mm, 222.75mm)
    doc.setLineDashPattern([2, 1.5], 0);
    doc.setDrawColor(130, 130, 130);
    doc.setLineWidth(0.2);

    // Center vertical cut trace (x = 105mm, top to bottom)
    const centerCutX = 105.0;
    doc.line(centerCutX, 0, centerCutX, pageHeight);

    // Horizontal cut traces (3 lines across the sheet)
    for (let r = 1; r < rows; r++) {
      const yLine = r * cellHeight;
      doc.line(0, yLine, pageWidth, yLine);
    }

    doc.setLineDashPattern([], 0);

    // Subtle edge scissor indicators at the page edges for quick alignment
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    doc.setTextColor(110, 110, 110);
    doc.text('✂', centerCutX, 2.5, { align: 'center' });
    doc.text('✂', centerCutX, pageHeight - 1.2, { align: 'center' });

    for (let r = 1; r < rows; r++) {
      const yLine = r * cellHeight;
      doc.text('✂', 1.5, yLine + 0.8);
      doc.text('✂', pageWidth - 3.5, yLine + 0.8);
    }

    // Faint top edge reminder
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(4.2);
    doc.text(
      '✂ BORDERLESS 4-CUT GRID · CUT ALONG DASHED LINES TO SEPARATE 8 SLIPS',
      pageWidth / 2,
      1.5,
      { align: 'center' }
    );

    // ─── 2. ROUNDED CORNER CARD ON EACH CUT-OUT SLIP ───────────────────────────
    pageTeams.forEach((team, idxOnPage) => {
      const col = idxOnPage % cols;
      const row = Math.floor(idxOnPage / cols);

      const cellX = col * cellWidth;
      const cellY = row * cellHeight;

      // Safe insets so straight cuts never clip the rounded card border
      const cardPadX = 3.0;
      const cardPadY = 2.5;
      const cardX = cellX + cardPadX;
      const cardY = cellY + cardPadY;
      const cardW = cellWidth - 2 * cardPadX; // 99mm
      const cardH = cellHeight - 2 * cardPadY; // 69.25mm

      // Card Frame with Rounded Corners
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.45);
      doc.roundedRect(cardX, cardY, cardW, cardH, 3.5, 3.5, 'S');

      // Inner element dimensions
      const innerPad = 2.5;
      const innerX = cardX + innerPad;
      const innerW = cardW - 2 * innerPad; // 94mm

      // ─── Header Banner: "Imposter Game - Team X" | "TEAM SLIP" ────────────────
      const headerY = cardY + 2.5;
      const headerH = 8.0;
      doc.setFillColor(0, 0, 0);
      doc.roundedRect(innerX, headerY, innerW, headerH, 2.2, 2.2, 'F');

      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.0);
      doc.text(`Imposter Game - Team ${team.teamNumber}`, innerX + 3.2, headerY + 5.4);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.text('TEAM SLIP', innerX + innerW - 3.2, headerY + 5.4, { align: 'right' });

      // ─── Auth / Login Credentials Box (Monochrome Rounded Box) ────────────────
      const authY = headerY + headerH + 2.2;
      const authH = 25.5;

      // Rounded border of Auth Box
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.45);
      doc.roundedRect(innerX, authY, innerW, authH, 2.5, 2.5, 'S');

      // Auth Box Mini Header Bar
      doc.setFillColor(0, 0, 0);
      doc.roundedRect(innerX + 0.3, authY + 0.3, innerW - 0.6, 4.2, 2.0, 2.0, 'F');

      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.2);
      doc.text('LOGIN CREDENTIALS (ENTER ON PHONE SCREEN)', innerX + innerW / 2, authY + 3.0, { align: 'center' });

      // Vertical Divider Line in Auth Box
      const midX = innerX + innerW / 2;
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.35);
      doc.line(midX, authY + 4.2, midX, authY + authH);

      // Left Half: TEAM NUMBER (Only the number, no "Table", no "1. ")
      const col1CenterX = innerX + innerW / 4;
      doc.setTextColor(0, 0, 0);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.0);
      doc.text('TEAM NUMBER', col1CenterX, authY + 8.2, { align: 'center' });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(18.0);
      doc.text(`${team.teamNumber}`, col1CenterX, authY + 16.5, { align: 'center' });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.8);
      doc.text('Enter into Team # box', col1CenterX, authY + 22.0, { align: 'center' });

      // Right Half: 4-LETTER CODE (No numbering prefix)
      const col2CenterX = midX + innerW / 4;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.0);
      doc.text('4-LETTER CODE', col2CenterX, authY + 8.2, { align: 'center' });

      doc.setFont('courier', 'bold');
      doc.setFontSize(18.0);
      doc.text(team.teamCode, col2CenterX, authY + 16.5, { align: 'center' });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.8);
      doc.text('Enter into 4-Letter Code box', col2CenterX, authY + 22.0, { align: 'center' });

      // ─── Bottom Section: Portal Box & Instructions (Left) + QR Code (Right) ───
      const bottomY = authY + authH + 2.2;
      const qrSize = 21.0; // 21mm x 21mm
      const qrX = innerX + innerW - qrSize - 0.5;
      const qrY = bottomY + 0.5;

      // Add high-resolution QR Code image
      doc.addImage(qrDataUrl, 'PNG', qrX, qrY, qrSize, qrSize);

      // Label under QR code
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.0);
      doc.setTextColor(60, 60, 60);
      doc.text('SCAN TO JOIN', qrX + qrSize / 2, qrY + qrSize + 2.5, { align: 'center' });

      // Left area of bottom section
      const leftW = innerW - qrSize - 4.0; // ~69mm
      const leftX = innerX;

      // Portal URL Box (Rounded)
      const urlY = bottomY + 0.5;
      const urlH = 7.5;
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.35);
      doc.roundedRect(leftX, urlY, leftW, urlH, 2.0, 2.0, 'S');

      doc.setTextColor(0, 0, 0);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.0);
      doc.text('PORTAL:', leftX + 2.5, urlY + 4.9);

      const urlFontSize = displayUrl.length > 35 ? 6.8 : 7.5;
      doc.setFont('courier', 'bold');
      doc.setFontSize(urlFontSize);
      doc.text(displayUrl, leftX + 15.0, urlY + 4.9);

      // Player Instructions (No mention of Table)
      const instY = urlY + urlH + 3.2;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.5);
      doc.setTextColor(0, 0, 0);
      doc.text('1. Scan QR code or visit portal on 1 phone.', leftX + 1.2, instY);
      doc.text('2. Enter Team Number & 4-Letter Code above.', leftX + 1.2, instY + 3.4);
      doc.text('3. Keep this slip secret from neighboring teams!', leftX + 1.2, instY + 6.8);
    });
  }

  const timestamp = new Date().toISOString().slice(0, 10);
  doc.save(`Imposter-Game-Team-Slips-${timestamp}.pdf`);
}
