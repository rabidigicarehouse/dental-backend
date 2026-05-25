const express = require('express');
const cors = require('cors');
const nodemailer = require('nodemailer');
const path = require('path');
const fs = require('fs');
let PDFDocument;
try {
  PDFDocument = require('pdfkit');
} catch (_e) {
  console.warn('[backend] pdfkit not installed. Patient-form PDF generation disabled. Run: cd backend && npm install');
}
require('dotenv').config();

const app = express();

function parseAllowedOrigins() {
  return [
    process.env.FRONTEND_URL,
    process.env.NEXT_PUBLIC_FRONTEND_URL,
    ...(process.env.ALLOWED_ORIGINS || '').split(','),
  ]
    .map((origin) => String(origin || '').trim())
    .filter(Boolean);
}

const allowedOrigins = parseAllowedOrigins();

app.use(cors({
  origin(origin, callback) {
    // Allow server-to-server requests, local tools, and same-process checks.
    if (!origin) {
      callback(null, true);
      return;
    }

    if (allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
      callback(null, true);
      return;
    }

    callback(new Error(`CORS blocked for origin: ${origin}`));
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  credentials: true,
}));
// Patient forms can be large (many fields, optional file uploads). Raise the
// JSON body limit so legitimate submissions aren't rejected by express.
app.use(express.json({ limit: '5mb' }));

const PORT = process.env.PORT || 5000;

// Setup nodemailer transporter helper
function getTransporter() {
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  // Fallback to console logs/mock if credentials are missing
  if (!user || !pass) {
    console.warn('\x1b[33m%s\x1b[0m', 'WARNING: SMTP_USER or SMTP_PASS not set. Emails will be logged to console in Mock Mode.');
    return {
      sendMail: async (mailOptions) => {
        console.log('\n================== MOCK EMAIL SENT ==================');
        console.log(`From: ${mailOptions.from}`);
        console.log(`To: ${mailOptions.to}`);
        console.log(`Subject: ${mailOptions.subject}`);
        console.log(`Body Snippet:\n${mailOptions.text || '(HTML Content)'}`);
        console.log('=====================================================\n');
        return { messageId: 'mock-id-12345' };
      }
    };
  }

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: process.env.SMTP_PORT === '465', // true for 465, false for other ports
    auth: { user, pass }
  });
}

// Logo image files exist in ../public
const LOGO_DARK_PATH = path.join(__dirname, '../public/main logo dark.png');
const LOGO_LIGHT_PATH = path.join(__dirname, '../public/main logo.png');

// Helper to determine if logo files are readable
function getLogoAttachment(useLight = false) {
  const filePath = useLight ? LOGO_LIGHT_PATH : LOGO_DARK_PATH;
  if (fs.existsSync(filePath)) {
    return [
      {
        filename: useLight ? 'main logo.png' : 'main logo dark.png',
        path: filePath,
        cid: 'logo' // referenced in HTML as <img src="cid:logo" />
      }
    ];
  }
  return [];
}

// Format dates nicely
function formatLongDate(dateStr) {
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch (e) {
    return dateStr;
  }
}

// API endpoint for booking appointments
app.post('/api/book', async (req, res) => {
  const { firstName, lastName, dob, phone, email, sex, reason, date, time } = req.body;
  console.log(`\n[API] Incoming booking request for: ${firstName} ${lastName} (${email})`);

  if (!firstName || !lastName || !email || !date || !time) {
    console.warn('⚠️ [API] Required fields missing from request');
    return res.status(400).json({ error: 'Required fields are missing.' });
  }

  const patientName = `${firstName} ${lastName}`;
  const formattedDate = formatLongDate(date);
  const clinicEmail = process.env.CLINIC_EMAIL || 'info@uedi.nyc';

  // Beautiful Patient confirmation HTML
  const patientHtml = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <title>Appointment Confirmed</title>
        <style>
          body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; background-color: #f7f9fa; color: #2e3e4a; margin: 0; padding: 0; -webkit-font-smoothing: antialiased; }
          .container { max-width: 600px; margin: 40px auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.05); border: 1px solid #eef1f2; }
          .header { background: linear-gradient(135deg, #1d2c36 0%, #165369 100%); padding: 35px 20px; text-align: center; }
          .header img { max-width: 200px; height: auto; }
          .content { padding: 40px 35px; }
          .welcome { font-size: 24px; font-weight: 700; color: #1d2c36; margin-top: 0; margin-bottom: 12px; }
          .intro { font-size: 16px; line-height: 1.6; color: #5c6c75; margin-bottom: 28px; }
          
          .card { background-color: #f3f7f9; border-radius: 12px; padding: 24px; border-left: 5px solid #4CB85C; margin-bottom: 28px; }
          .card-row { display: flex; margin-bottom: 14px; }
          .card-row:last-child { margin-bottom: 0; }
          .card-label { width: 120px; font-weight: 700; color: #165369; font-size: 14px; text-transform: uppercase; letter-spacing: 0.5px; }
          .card-value { flex: 1; font-size: 15px; color: #2e3e4a; font-weight: 600; }
          
          .clinic-info { font-size: 14px; color: #7d8a93; line-height: 1.5; margin-top: 15px; border-top: 1px dashed #dbe3e6; padding-top: 15px; }
          
          .btn-wrap { text-align: center; margin: 30px 0 15px; }
          .btn { background-color: #4CB85C; color: #ffffff !important; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 15px; display: inline-block; box-shadow: 0 6px 18px rgba(76, 184, 92, 0.3); transition: all 0.2s ease; }
          
          .footer { background-color: #f7f9fa; padding: 25px; text-align: center; font-size: 13px; color: #9aa7b0; border-top: 1px solid #eef1f2; }
          .footer a { color: #165369; text-decoration: none; font-weight: bold; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <!-- logo attached via cid -->
            <img src="cid:logo" alt="Upper East Dental Innovations">
          </div>
          <div class="content">
            <h1 class="welcome">Appointment Confirmed!</h1>
            <p class="intro">Dear ${firstName}, your appointment at Upper East Dental Innovations has been successfully scheduled. We look forward to providing you with exceptional dental care.</p>
            
            <div class="card">
              <div class="card-row">
                <div class="card-label">Date</div>
                <div class="card-value">${formattedDate}</div>
              </div>
              <div class="card-row">
                <div class="card-label">Time Slot</div>
                <div class="card-value">${time}</div>
              </div>
              <div class="card-row">
                <div class="card-label">Provider</div>
                <div class="card-value">Dr. Harvey</div>
              </div>
              <div class="card-row">
                <div class="card-label">Reason</div>
                <div class="card-value">${reason}</div>
              </div>
            </div>

            <div class="clinic-info">
              <strong>Location Details:</strong><br>
              Upper East Dental Innovations<br>
              121 East 60th Street, Suite 1B (Between Park & Lexington)<br>
              New York, NY 10022<br>
              Phone: +1 (212) 697-1701 | Email: info@uedi.nyc
            </div>
            
            <p class="intro" style="margin-top: 20px; font-size: 14px;"><em>If you need to reschedule or cancel your appointment, please contact us at least 24 hours in advance.</em></p>
          </div>
          <div class="footer">
            © ${new Date().getFullYear()} Upper East Dental Innovations. All rights reserved.<br>
            Visit us at <a href="https://uedi.nyc">uedi.nyc</a>
          </div>
        </div>
      </body>
    </html>
  `;

  // Beautiful Clinic notification HTML
  const clinicHtml = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <title>New Appointment Booked</title>
        <style>
          body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; background-color: #f7f9fa; color: #2e3e4a; margin: 0; padding: 0; }
          .container { max-width: 600px; margin: 40px auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.05); border: 1px solid #eef1f2; }
          .header { background: #1d2c36; padding: 25px 20px; text-align: center; }
          .header img { max-width: 180px; height: auto; }
          .content { padding: 40px 35px; }
          .title { font-size: 22px; font-weight: 700; color: #1d2c36; margin-top: 0; margin-bottom: 20px; border-bottom: 2px solid #eef1f2; padding-bottom: 12px; }
          
          .grid { width: 100%; border-collapse: collapse; margin-bottom: 25px; }
          .grid th { background-color: #f3f7f9; text-align: left; padding: 12px 16px; font-size: 13px; font-weight: 700; color: #165369; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 1px solid #eef1f2; }
          .grid td { padding: 14px 16px; font-size: 15px; color: #2e3e4a; border-bottom: 1px solid #eef1f2; }
          .grid tr:last-child td { border-bottom: none; }
          
          .footer { background-color: #f7f9fa; padding: 20px; text-align: center; font-size: 13px; color: #9aa7b0; border-top: 1px solid #eef1f2; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <img src="cid:logo" alt="Upper East Dental Innovations">
          </div>
          <div class="content">
            <h1 class="title">New Appointment Request</h1>
            <p style="font-size: 15px; color: #5c6c75; margin-bottom: 25px;">A new appointment has been scheduled through the website. Here are the details:</p>
            
            <table class="grid">
              <thead>
                <tr>
                  <th colspan="2">Patient Information</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style="width: 140px; font-weight: bold;">Full Name</td>
                  <td>${patientName}</td>
                </tr>
                <tr>
                  <td style="font-weight: bold;">Date of Birth</td>
                  <td>${dob || 'Not provided'}</td>
                </tr>
                <tr>
                  <td style="font-weight: bold;">Sex</td>
                  <td>${sex || 'Not provided'}</td>
                </tr>
                <tr>
                  <td style="font-weight: bold;">Phone</td>
                  <td>+1 ${phone}</td>
                </tr>
                <tr>
                  <td style="font-weight: bold;">Email</td>
                  <td><a href="mailto:${email}">${email}</a></td>
                </tr>
                <tr>
                  <td style="font-weight: bold;">Reason</td>
                  <td>${reason}</td>
                </tr>
              </tbody>
            </table>

            <table class="grid">
              <thead>
                <tr>
                  <th colspan="2">Schedule Details</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style="width: 140px; font-weight: bold;">Requested Slot</td>
                  <td style="font-weight: bold; color: #4CB85C;">${formattedDate} at ${time}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="footer">
            Website Booking Engine Notification
          </div>
        </div>
      </body>
    </html>
  `;

  try {
    const transporter = getTransporter();
    const logoAttachment = getLogoAttachment(true); // Using light background logo (main logo.png) which has white text for the dark header

    console.log('[API] Attempting to send confirmation to patient & clinic...');
    // 1. Send confirmation to Patient
    await transporter.sendMail({
      from: `"Upper East Dental Innovations" <${process.env.SMTP_USER || 'info@uedi.nyc'}>`,
      to: email,
      subject: `Your Appointment is Confirmed! - Upper East Dental Innovations`,
      text: `Dear ${firstName}, your appointment has been scheduled for ${formattedDate} at ${time} for ${reason}. We look forward to seeing you!`,
      html: patientHtml,
      attachments: logoAttachment
    });
    console.log(`[API] Patient confirmation sent to ${email}`);

    // 2. Send notification to Clinic
    await transporter.sendMail({
      from: `"UEDI Web Engine" <${process.env.SMTP_USER || 'info@uedi.nyc'}>`,
      to: clinicEmail,
      subject: `New Appt: ${patientName} - ${formattedDate} @ ${time}`,
      text: `New appointment request from ${patientName} (${phone}, ${email}) on ${formattedDate} at ${time} for ${reason}.`,
      html: clinicHtml,
      attachments: logoAttachment
    });
    console.log(`[API] Clinic notification sent to ${clinicEmail}`);

    console.log('✅ [API] Booking flow successfully processed!');
    res.status(200).json({ success: true, message: 'Emails sent successfully.' });
  } catch (error) {
    console.error('❌ [API] Error processing booking emails:', error);
    res.status(500).json({ error: 'Failed to process booking emails.' });
  }
});

// API endpoint for Get in Touch form submissions
app.post('/api/contact', async (req, res) => {
  const { name, email, phone, message } = req.body;
  console.log(`\n[API] Incoming contact inquiry from: ${name} (${email})`);

  if (!name || !email || !message) {
    console.warn('⚠️ [API] Required fields missing from contact inquiry');
    return res.status(400).json({ error: 'Required fields are missing.' });
  }

  const clinicEmail = process.env.CLINIC_EMAIL || 'info@uedi.nyc';

  const contactHtml = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <title>New Website Inquiry</title>
        <style>
          body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; background-color: #f7f9fa; color: #2e3e4a; margin: 0; padding: 0; }
          .container { max-width: 600px; margin: 40px auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.05); border: 1px solid #eef1f2; }
          .header { background: #1d2c36; padding: 25px 20px; text-align: center; }
          .header img { max-width: 180px; height: auto; }
          .content { padding: 40px 35px; }
          .title { font-size: 22px; font-weight: 700; color: #1d2c36; margin-top: 0; margin-bottom: 20px; border-bottom: 2px solid #eef1f2; padding-bottom: 12px; }
          
          .info-block { margin-bottom: 20px; }
          .info-label { font-size: 13px; font-weight: 700; color: #165369; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 4px; }
          .info-value { font-size: 15px; color: #2e3e4a; font-weight: 600; }
          
          .msg-card { background-color: #f3f7f9; border-radius: 8px; padding: 18px; border-left: 4px solid #165369; margin-top: 20px; }
          .msg-text { font-size: 15px; color: #2e3e4a; line-height: 1.6; white-space: pre-wrap; margin: 0; }
          
          .footer { background-color: #f7f9fa; padding: 20px; text-align: center; font-size: 13px; color: #9aa7b0; border-top: 1px solid #eef1f2; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <img src="cid:logo" alt="Upper East Dental Innovations">
          </div>
          <div class="content">
            <h1 class="title">New Website Inquiry</h1>
            
            <div class="info-block">
              <div class="info-label">Name</div>
              <div class="info-value">${name}</div>
            </div>
            
            <div class="info-block">
              <div class="info-label">Email</div>
              <div class="info-value"><a href="mailto:${email}">${email}</a></div>
            </div>
            
            <div class="info-block">
              <div class="info-label">Phone</div>
              <div class="info-value">${phone || 'Not provided'}</div>
            </div>
            
            <div class="info-block" style="margin-bottom: 0;">
              <div class="info-label">Message</div>
              <div class="msg-card">
                <p class="msg-text">${message}</p>
              </div>
            </div>
          </div>
          <div class="footer">
            Website Contact Form Submission
          </div>
        </div>
      </body>
    </html>
  `;

  // Patient auto-acknowledgment email html
  const ackHtml = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <title>Thank you for contacting us</title>
        <style>
          body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; background-color: #f7f9fa; color: #2e3e4a; margin: 0; padding: 0; }
          .container { max-width: 600px; margin: 40px auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.05); border: 1px solid #eef1f2; }
          .header { background: linear-gradient(135deg, #1d2c36 0%, #165369 100%); padding: 35px 20px; text-align: center; }
          .header img { max-width: 200px; height: auto; }
          .content { padding: 40px 35px; }
          .welcome { font-size: 24px; font-weight: 700; color: #1d2c36; margin-top: 0; margin-bottom: 12px; }
          .intro { font-size: 16px; line-height: 1.6; color: #5c6c75; margin-bottom: 28px; }
          .footer { background-color: #f7f9fa; padding: 25px; text-align: center; font-size: 13px; color: #9aa7b0; border-top: 1px solid #eef1f2; }
          .footer a { color: #165369; text-decoration: none; font-weight: bold; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <img src="cid:logo" alt="Upper East Dental Innovations">
          </div>
          <div class="content">
            <h1 class="welcome">Thank You for Reaching Out!</h1>
            <p class="intro">Dear ${name},<br><br>We have received your message sent via our website contact form. Our team is reviewing your inquiry and we will get back to you as soon as possible.</p>
            <p class="intro">If you need immediate assistance or would like to speak with our office directly, please call us at <strong>+1 (212) 697-1701</strong>.</p>
            <p class="intro">Best regards,<br><strong>Upper East Dental Innovations Team</strong></p>
          </div>
          <div class="footer">
            © ${new Date().getFullYear()} Upper East Dental Innovations. All rights reserved.<br>
            Visit us at <a href="https://uedi.nyc">uedi.nyc</a>
          </div>
        </div>
      </body>
    </html>
  `;

  try {
    const transporter = getTransporter();
    const logoAttachment = getLogoAttachment(true);

    console.log('[API] Sending inquiry notification & patient acknowledgment...');
    // 1. Send inquiry notification to Clinic
    await transporter.sendMail({
      from: `"UEDI Contact Form" <${process.env.SMTP_USER || 'info@uedi.nyc'}>`,
      to: clinicEmail,
      subject: `New Web Inquiry: ${name}`,
      text: `New message from ${name} (${phone || 'N/A'}, ${email}):\n\n${message}`,
      html: contactHtml,
      attachments: logoAttachment
    });
    console.log(`[API] Clinic inquiry notification sent to ${clinicEmail}`);

    // 2. Send automatic acknowledgment to Patient
    await transporter.sendMail({
      from: `"Upper East Dental Innovations" <${process.env.SMTP_USER || 'info@uedi.nyc'}>`,
      to: email,
      subject: `We Received Your Message - Upper East Dental Innovations`,
      text: `Hello ${name}, thank you for contacting Upper East Dental Innovations. We have received your message and will get back to you shortly.`,
      html: ackHtml,
      attachments: logoAttachment
    });
    console.log(`[API] Patient acknowledgment sent to ${email}`);

    console.log('✅ [API] Contact inquiry successfully processed!');
    res.status(200).json({ success: true, message: 'Messages sent successfully.' });
  } catch (error) {
    console.error('❌ [API] Error processing contact emails:', error);
    res.status(500).json({ error: 'Failed to process contact message.' });
  }
});

// =====================================================================
// Patient Form Submissions (Patient Form, Medical History, Covid-19,
// Patient Screening) — generate PDF + email to clinic + ack to patient.
// =====================================================================

function buildFormPdf({ formTitle, patientName, patientEmail, fields }) {
  if (!PDFDocument) throw new Error('PDF generation unavailable: pdfkit not installed.');
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 50 });
      const chunks = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // ---- Header band ----
      doc.rect(0, 0, doc.page.width, 110).fill('#165369');
      try {
        if (fs.existsSync(LOGO_LIGHT_PATH)) {
          doc.image(LOGO_LIGHT_PATH, 50, 32, { width: 140 });
        }
      } catch (_e) { /* logo optional */ }
      doc
        .fillColor('#ffffff')
        .font('Helvetica-Bold')
        .fontSize(18)
        .text(formTitle, 50, 75, { align: 'right', width: doc.page.width - 100 });
      doc.fillColor('#000000').moveDown(3);

      // ---- Summary band ----
      const summaryY = 130;
      doc.fillColor('#1d2c36').font('Helvetica-Bold').fontSize(11)
        .text(`Submitted: ${new Date().toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' })}`, 50, summaryY);
      if (patientName) doc.text(`Patient: ${patientName}`, 50, summaryY + 16);
      if (patientEmail) doc.text(`Email: ${patientEmail}`, 50, summaryY + 32);

      // ---- Divider ----
      const startY = summaryY + (patientName || patientEmail ? 60 : 30);
      doc.moveTo(50, startY).lineTo(doc.page.width - 50, startY).strokeColor('#cfd8dc').lineWidth(1).stroke();

      // ---- Fields ----
      let y = startY + 18;
      const colLabelX = 50;
      const colValueX = 220;
      const valueWidth = doc.page.width - colValueX - 50;

      doc.font('Helvetica').fontSize(10);
      fields.forEach((f) => {
        const label = String(f.label || '').slice(0, 200);
        const value = String(f.value || '').slice(0, 1000);
        const labelHeight = doc.heightOfString(label, { width: colValueX - colLabelX - 10 });
        const valueHeight = doc.heightOfString(value || '—', { width: valueWidth });
        const rowHeight = Math.max(labelHeight, valueHeight) + 10;

        // Page break check
        if (y + rowHeight > doc.page.height - 70) {
          doc.addPage();
          y = 50;
        }

        doc.fillColor('#5c6c75').font('Helvetica-Bold').fontSize(9.5)
          .text(label, colLabelX, y, { width: colValueX - colLabelX - 10 });
        doc.fillColor('#1d2c36').font('Helvetica').fontSize(10)
          .text(value || '—', colValueX, y, { width: valueWidth });
        y += rowHeight;
        // separator
        doc.moveTo(50, y - 4).lineTo(doc.page.width - 50, y - 4).strokeColor('#eef2f5').lineWidth(0.5).stroke();
      });

      // ---- Footer ----
      const footY = doc.page.height - 50;
      doc.fontSize(8).fillColor('#9aa7b0').text(
        'Upper East Dental Innovations · 121 East 60th Street, Suite 1B, New York, NY 10022 · (212) 697-1701',
        50, footY,
        { width: doc.page.width - 100, align: 'center' }
      );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

app.post('/api/forms/submit', async (req, res) => {
  const { formType, patientName, patientEmail, fields } = req.body || {};
  console.log(`\n[API] Incoming patient-form submission: ${formType} (${patientName || 'anonymous'})`);

  if (!formType || !Array.isArray(fields) || fields.length === 0) {
    return res.status(400).json({ error: 'Missing formType or fields.' });
  }

  // Server-side validation: every field must have a non-empty value
  const missing = fields.filter((f) => !f.value || String(f.value).trim() === '');
  if (missing.length > 0) {
    return res.status(400).json({
      error: 'All fields are required.',
      missingLabels: missing.map((f) => f.label || '(unnamed)'),
    });
  }

  const FORM_TITLES = {
    'patient-form': 'New Patient Form',
    'medical-history': 'Medical History Form',
    'covid19': 'Covid-19 Screening Form',
    'patient-screening': 'Patient Screening Form',
  };
  const formTitle = FORM_TITLES[formType] || 'Patient Form';

  const clinicEmail = process.env.CLINIC_EMAIL || 'info@uedi.nyc';
  const fromAddress = `"UEDI Patient Forms" <${process.env.SMTP_USER || 'info@uedi.nyc'}>`;

  // Try to build a PDF attachment. Fall back to HTML body if pdfkit missing.
  let pdfBuffer = null;
  try {
    pdfBuffer = await buildFormPdf({ formTitle, patientName, patientEmail, fields });
  } catch (err) {
    console.warn('[API] PDF generation skipped:', err.message);
  }

  // Plain-text fallback body for the clinic email
  const textLines = [
    `${formTitle}`,
    `Submitted: ${new Date().toLocaleString()}`,
    patientName ? `Patient: ${patientName}` : '',
    patientEmail ? `Email: ${patientEmail}` : '',
    '',
    '------ Submitted Fields ------',
    ...fields.map((f) => `${f.label}: ${f.value}`),
  ].filter(Boolean).join('\n');

  // HTML body (fallback / preview of PDF inside the email)
  const rowsHtml = fields.map((f) => `
    <tr>
      <td style="padding:8px 14px;border-bottom:1px solid #eef2f5;font-weight:600;color:#5c6c75;font-size:13px;width:34%;vertical-align:top;">${escapeHtml(f.label)}</td>
      <td style="padding:8px 14px;border-bottom:1px solid #eef2f5;color:#1d2c36;font-size:14px;vertical-align:top;">${escapeHtml(String(f.value)).replace(/\n/g,'<br>')}</td>
    </tr>`).join('');
  const clinicHtml = `
    <div style="font-family:Helvetica,Arial,sans-serif;background:#f7f9fa;padding:32px;color:#2e3e4a;">
      <div style="max-width:720px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #eef1f2;box-shadow:0 10px 30px rgba(0,0,0,.06);">
        <div style="background:linear-gradient(135deg,#1d2c36,#165369);color:#fff;padding:24px 28px;">
          <div style="font-size:11px;letter-spacing:2px;opacity:.7;text-transform:uppercase;">New Submission</div>
          <h2 style="margin:6px 0 0;font-size:22px;">${formTitle}</h2>
        </div>
        <div style="padding:22px 28px;">
          <p style="margin:0 0 6px;font-size:14px;"><strong>Submitted:</strong> ${new Date().toLocaleString()}</p>
          ${patientName ? `<p style="margin:0 0 6px;font-size:14px;"><strong>Patient:</strong> ${escapeHtml(patientName)}</p>` : ''}
          ${patientEmail ? `<p style="margin:0 0 14px;font-size:14px;"><strong>Email:</strong> ${escapeHtml(patientEmail)}</p>` : ''}
          <table style="width:100%;border-collapse:collapse;margin-top:8px;border:1px solid #eef2f5;border-radius:8px;overflow:hidden;">${rowsHtml}</table>
          ${pdfBuffer ? `<p style="margin:18px 0 0;font-size:13px;color:#5c6c75;">📄 The complete form is attached as a PDF.</p>` : ''}
        </div>
      </div>
    </div>`;

  try {
    const transporter = getTransporter();

    // 1) Clinic notification with PDF (if available)
    const clinicMail = {
      from: fromAddress,
      to: clinicEmail,
      subject: `[${formTitle}] ${patientName || 'New submission'}`,
      text: textLines,
      html: clinicHtml,
      attachments: pdfBuffer
        ? [{ filename: `${formType}-${Date.now()}.pdf`, content: pdfBuffer, contentType: 'application/pdf' }]
        : [],
    };
    await transporter.sendMail(clinicMail);
    console.log(`[API] Clinic notified at ${clinicEmail} (${pdfBuffer ? 'with PDF' : 'no PDF'})`);

    // 2) Patient acknowledgment (only if we have their email)
    if (patientEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patientEmail)) {
      const ackHtml = `
        <div style="font-family:Helvetica,Arial,sans-serif;background:#f7f9fa;padding:32px;color:#2e3e4a;">
          <div style="max-width:600px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #eef1f2;">
            <div style="background:linear-gradient(135deg,#1d2c36,#165369);color:#fff;padding:28px;text-align:center;">
              <h2 style="margin:0;font-size:22px;">Thank you, ${escapeHtml(patientName || 'Patient')}</h2>
            </div>
            <div style="padding:26px 28px;line-height:1.65;font-size:15px;">
              <p style="margin:0 0 14px;">We have received your <strong>${formTitle}</strong> submission. Our team will review it and follow up with you shortly.</p>
              <p style="margin:0 0 18px;">If you need to update any details before your appointment, just reply to this email or call us at <strong>(212) 697-1701</strong>.</p>
              <p style="margin:0;color:#5c6c75;font-size:13px;">— Upper East Dental Innovations</p>
            </div>
          </div>
        </div>`;
      await transporter.sendMail({
        from: fromAddress,
        to: patientEmail,
        subject: `We received your ${formTitle} – Upper East Dental Innovations`,
        text: `Hello ${patientName || 'Patient'},\n\nWe have received your ${formTitle} submission. We will follow up with you shortly.\n\n— Upper East Dental Innovations`,
        html: ackHtml,
      });
      console.log(`[API] Patient acknowledgment sent to ${patientEmail}`);
    }

    res.status(200).json({ success: true, message: 'Form submitted successfully.' });
  } catch (error) {
    console.error('❌ [API] Error processing form submission:', error);
    res.status(500).json({ error: 'Failed to send form. Please try again.' });
  }
});

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// Start the Express server
app.listen(PORT, () => {
  console.log(`\n=====================================================`);
  console.log(`Server running on port ${PORT}`);
  console.log(`Allowed frontend origins: ${allowedOrigins.length ? allowedOrigins.join(', ') : 'all origins (no env configured)'}`);
  console.log(`Backend endpoints:`);
  console.log(`  - POST http://localhost:${PORT}/api/book`);
  console.log(`  - POST http://localhost:${PORT}/api/contact`);
  console.log(`  - POST http://localhost:${PORT}/api/forms/submit`);
  console.log(`=====================================================\n`);
});
