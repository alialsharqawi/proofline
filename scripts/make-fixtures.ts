import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

const OUT_DIR = path.resolve(process.cwd(), 'public', 'fixtures');

const STRONG_BUILDER_LINES = [
  'NADIA HADDAD',
  'AI-First Full-Stack Engineer | Remote (UTC+2, 5h US Eastern overlap)',
  'Email: nadia.haddad@example.com | Phone: +1 (415) 555-0142',
  'GitHub: https://github.com/lanternfield-demo/lead-router-agent',
  '',
  'SUMMARY',
  'Full-stack TypeScript engineer with 5 years of production experience shipping',
  'Next.js web apps, CRM webhook automations, and structured LLM workflows for',
  'small distributed teams.',
  '',
  'EXPERIENCE',
  'Senior Product Engineer — Northstar Field Ops (Remote) | 2023-04 to present',
  '- Built AI automations for lead routing and HubSpot CRM enrichment in Next.js',
  '  and TypeScript, cutting manual triage time by 64% across 18 local service clients.',
  '- Owned webhook reliability pipeline processing 42,000 lead events per month with',
  '  idempotent retries, PostgreSQL audit logs, and automated Slack alerts.',
  '- Built client attribution reporting dashboards in SQL and React showing weekly',
  '  cost-per-qualified-lead across paid search and Meta campaigns.',
  '',
  'Full-Stack Engineer — Brightloop Studio (Remote) | 2021-01 to 2023-03',
  '- Shipped multi-tenant Next.js and Node.js APIs serving 12,000 monthly active users.',
  '- Integrated Zapier, Stripe webhooks, and custom TypeScript workers to automate',
  '  onboarding sequences and invoice reconciliation.',
  '- Wrote unit and integration test suites (Vitest, Playwright) covering 85% of',
  '  billing and lead-intake flows.',
  '',
  'SELECTED PROJECTS',
  '- lead-router-agent: Open-source TypeScript lead classifier and CRM webhook worker',
  '  with schema validation, deterministic fallback rules, and Vitest coverage.',
];

const DUPLICATE_BUILDER_LINES = [
  'NADIA HADDAD — UPDATED CV (2026)',
  'Contact: NADIA.HADDAD@example.com | Tel: +1-415-555-0142',
  'Repo: https://github.com/lanternfield-demo/lead-router-agent',
  '',
  'PROFILE',
  'Full-stack TypeScript engineer specializing in Next.js, CRM webhook automation,',
  'and production LLM workflows for remote growth teams.',
  '',
  'RECENT WORK',
  'Senior Product Engineer, Northstar Field Ops (2023-04 - present)',
  '- Built AI automations for lead routing and HubSpot CRM enrichment in Next.js',
  '  and TypeScript, reducing manual triage time by 64% across 18 clients.',
  '- Maintained webhook ingestion processing 42,000 monthly events with PostgreSQL',
  '  audit trails and weekly SQL attribution reports.',
  '',
  'Full-Stack Engineer, Brightloop Studio (2021-01 - 2023-03)',
  '- Delivered TypeScript and Next.js applications for 12,000 monthly active users',
  '  with automated onboarding and Stripe webhook sync.',
];

async function createTextPdf(lines: string[], outputPath: string): Promise<void> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([612, 792]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  let y = 748;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (line.length > 0) {
      const isHeading = i === 0 || line === line.toUpperCase();
      page.drawText(line, {
        x: 48,
        y,
        size: i === 0 ? 15 : isHeading ? 11 : 10,
        font: isHeading ? boldFont : font,
        color: rgb(0.1, 0.12, 0.16),
      });
    }
    y -= i === 0 ? 22 : 16;
  }

  const bytes = await pdfDoc.save();
  await writeFile(outputPath, bytes);
}

async function createScannedVectorOnlyPdf(outputPath: string): Promise<void> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([612, 792]);

  // Draw purely vector shapes simulating a scanned page with zero extractable text layer.
  page.drawRectangle({
    x: 44,
    y: 44,
    width: 524,
    height: 704,
    borderColor: rgb(0.75, 0.78, 0.82),
    borderWidth: 1,
    color: rgb(0.98, 0.98, 0.99),
  });

  // Header block bar
  page.drawRectangle({
    x: 68,
    y: 694,
    width: 220,
    height: 18,
    color: rgb(0.25, 0.28, 0.34),
  });

  // Simulated text lines as grey bars
  for (let i = 0; i < 18; i += 1) {
    const y = 650 - i * 28;
    const width = i % 4 === 0 ? 150 : 440 - (i % 3) * 45;
    page.drawRectangle({
      x: 68,
      y,
      width,
      height: i % 4 === 0 ? 10 : 6,
      color: i % 4 === 0 ? rgb(0.45, 0.48, 0.54) : rgb(0.72, 0.75, 0.8),
    });
  }

  const bytes = await pdfDoc.save();
  await writeFile(outputPath, bytes);
}

async function createStandardDocx(outputPath: string): Promise<void> {
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            heading: HeadingLevel.TITLE,
            children: [new TextRun({ text: 'Devon Okafor', bold: true })],
          }),
          new Paragraph({
            children: [
              new TextRun(
                'Full-Stack TypeScript & Automation Engineer | Remote (Chicago, IL)',
              ),
            ],
          }),
          new Paragraph({
            children: [
              new TextRun(
                'Email: devon.okafor@example.com | Phone: (312) 555-0188 | Portfolio: https://devon-okafor.example.com',
              ),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            children: [new TextRun('Summary')],
          }),
          new Paragraph({
            children: [
              new TextRun(
                'Product-focused software engineer with 6 years building TypeScript web platforms, CRM integrations, and internal AI assistants for growth marketing teams.',
              ),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            children: [new TextRun('Experience')],
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: 'Staff-Track Full-Stack Engineer — Cedarline Digital (2022-06 to present)',
                bold: true,
              }),
            ],
          }),
          new Paragraph({
            text: 'Shipped an LLM-assisted campaign QA and landing-page copy pipeline in Next.js and Node.js used by 24 account managers across 90 client accounts.',
            bullet: { level: 0 },
          }),
          new Paragraph({
            text: 'Built HubSpot, Salesforce, and Meta Ads webhook pipelines syncing 110,000 monthly leads with 99.7% delivery reliability and automated schema checks.',
            bullet: { level: 0 },
          }),
          new Paragraph({
            text: 'Designed PostgreSQL attribution models and executive reporting views that cut weekly agency reporting prep from 14 hours to 2 hours.',
            bullet: { level: 0 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: 'Software Engineer — Harborlight Commerce (2020-02 to 2022-05)',
                bold: true,
              }),
            ],
          }),
          new Paragraph({
            text: 'Developed React, TypeScript, and Express services powering checkout analytics and automated lifecycle email triggers.',
            bullet: { level: 0 },
          }),
          new Paragraph({
            text: 'Mentored two junior engineers and led migration to strict TypeScript and automated CI verification.',
            bullet: { level: 0 },
          }),
        ],
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  await writeFile(outputPath, buffer);
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  await createTextPdf(
    STRONG_BUILDER_LINES,
    path.join(OUT_DIR, '01-strong-builder.pdf'),
  );
  await createStandardDocx(path.join(OUT_DIR, '02-standard.docx'));
  await createScannedVectorOnlyPdf(path.join(OUT_DIR, '03-scanned.pdf'));
  await createTextPdf(
    DUPLICATE_BUILDER_LINES,
    path.join(OUT_DIR, '04-duplicate-of-01.pdf'),
  );

  console.log('Generated 4 fixtures in public/fixtures/.');
}

main().catch((err) => {
  console.error('Failed to generate fixtures:', err);
  process.exit(1);
});
