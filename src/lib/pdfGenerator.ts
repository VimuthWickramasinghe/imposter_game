import jsPDF from 'jspdf';
import type { GeneratedTeam } from '@/store/gameStore';

/**
 * Generates an A4 PDF with cut-out team login slips and triggers an immediate download.
 * Incorporates the configured login URL from .env / Google Cloud Secret Manager.
 */
export function downloadTeamSlipsPdf(
  teams: GeneratedTeam[],
  loginUrlOverride?: string
) {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const marginLeft = 14;
  const marginTop = 16;
  const gapX = 8;
  const gapY = 8;
  const cols = 2;
  const rows = 3;
  const slipWidth = (pageWidth - marginLeft * 2 - gapX) / cols; // ~87mm
  const slipHeight = (pageHeight - marginTop * 2 - gapY * 2) / rows; // ~82.6mm

  const slipsPerPage = cols * rows;

  // Resolve login URL strictly from passed override (runtime Secret Manager / .env API)
  // or build-time environment variable, with a graceful browser fallback.
  const resolvedLoginUrl = (
    loginUrlOverride ||
    process.env.NEXT_PUBLIC_LOGIN_URL ||
    (typeof window !== 'undefined' ? window.location.origin : '')
  ).trim();

  teams.forEach((team, index) => {
    const pageIndex = Math.floor(index / slipsPerPage);
    const slipOnPageIndex = index % slipsPerPage;

    if (pageIndex > 0 && slipOnPageIndex === 0) {
      doc.addPage();
    }

    const col = slipOnPageIndex % cols;
    const row = Math.floor(slipOnPageIndex / cols);

    const x = marginLeft + col * (slipWidth + gapX);
    const y = marginTop + row * (slipHeight + gapY);

    // 1. Dashed Border around slip (Cut guide)
    doc.setLineDashPattern([2.5, 2], 0);
    doc.setDrawColor(160, 160, 160);
    doc.setLineWidth(0.4);
    doc.roundedRect(x, y, slipWidth, slipHeight, 3, 3, 'S');

    // Reset dash pattern
    doc.setLineDashPattern([], 0);

    // 2. Slip Header Bar
    doc.setFillColor(17, 24, 39); // Gray-900
    doc.roundedRect(x + 3, y + 3, slipWidth - 6, 8.5, 2, 2, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(`TEAM ${team.teamNumber}`, x + 6, y + 8.5);

    doc.setFontSize(7);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(209, 213, 219);
    doc.text('PLAYER LOGIN TICKET', x + slipWidth - 34, y + 8.5);

    // 3. Code Box (Light Gray Card)
    const codeBoxY = y + 14;
    const codeBoxH = 22;
    doc.setFillColor(243, 244, 246);
    doc.setDrawColor(229, 231, 235);
    doc.setLineWidth(0.3);
    doc.roundedRect(x + 4, codeBoxY, slipWidth - 8, codeBoxH, 2.5, 2.5, 'FD');

    doc.setTextColor(107, 114, 128);
    doc.setFontSize(6.5);
    doc.setFont('helvetica', 'bold');
    doc.text('TEAM LOGIN CODE', x + slipWidth / 2, codeBoxY + 4.8, { align: 'center' });

    // Big Bold Code
    doc.setTextColor(15, 23, 42);
    doc.setFont('courier', 'bold');
    doc.setFontSize(18);
    doc.text(team.teamCode, x + slipWidth / 2, codeBoxY + 13.5, { align: 'center' });

    // Team number subtext
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(75, 85, 99);
    doc.text(`Table / Team Number: #${team.teamNumber}`, x + slipWidth / 2, codeBoxY + 19, { align: 'center' });

    // 4. Login URL Card (Configured via .env / Google Cloud Secret Manager)
    const urlBoxY = codeBoxY + codeBoxH + 2.5;
    const urlBoxH = 9;
    doc.setFillColor(238, 242, 255); // Indigo-50
    doc.setDrawColor(199, 210, 254); // Indigo-200
    doc.setLineWidth(0.3);
    doc.roundedRect(x + 4, urlBoxY, slipWidth - 8, urlBoxH, 2, 2, 'FD');

    doc.setTextColor(67, 56, 202); // Indigo-700
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6);
    doc.text('LOGIN URL / GAME PORTAL', x + slipWidth / 2, urlBoxY + 3.4, { align: 'center' });

    doc.setTextColor(30, 58, 138); // Blue-900
    doc.setFont('helvetica', 'bold');
    const urlText = resolvedLoginUrl || 'http://localhost:3000';
    // Dynamically scale font size if URL is long
    const urlFontSize = urlText.length > 42 ? 5.8 : urlText.length > 32 ? 6.5 : 7.5;
    doc.setFontSize(urlFontSize);
    doc.text(urlText, x + slipWidth / 2, urlBoxY + 7.2, { align: 'center' });

    // 5. Instructions
    const textStartY = urlBoxY + urlBoxH + 3.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(75, 85, 99);
    doc.text('1. Open the URL above on your mobile phone / laptop.', x + 5, textStartY);
    doc.text(`2. Select Team #${team.teamNumber} & enter code: ${team.teamCode}`, x + 5, textStartY + 3.8);
    doc.text('3. Keep your screen open and wait for host to start.', x + 5, textStartY + 7.6);

    // 6. Pairing & Cut Note
    if (team.pairedWithTeam) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(37, 99, 235);
      doc.text(`Collaborator: Team ${team.pairedWithTeam}`, x + 5, textStartY + 12);
    }

    doc.setFont('helvetica', 'italic');
    doc.setFontSize(5.5);
    doc.setTextColor(156, 163, 175);
    doc.text('✂ Cut along dashed line to hand out', x + slipWidth - 5, y + slipHeight - 2.5, { align: 'right' });
  });

  const timestamp = new Date().toISOString().slice(0, 10);
  doc.save(`Imposter-Game-Team-Slips-${timestamp}.pdf`);
}
