const nodemailer = require('nodemailer');
require('dotenv').config();

console.log('--- Nodemailer SMTP Connection Test ---');
console.log('SMTP_HOST:', process.env.SMTP_HOST || 'smtp.gmail.com');
console.log('SMTP_PORT:', process.env.SMTP_PORT || '587');
console.log('SMTP_USER:', process.env.SMTP_USER);
console.log('SMTP_PASS:', process.env.SMTP_PASS ? '****** (Set)' : 'Not Set');
console.log('CLINIC_EMAIL:', process.env.CLINIC_EMAIL);

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.gmail.com',
  port: parseInt(process.env.SMTP_PORT || '587', 10),
  secure: process.env.SMTP_PORT === '465',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  },
  connectionTimeout: 10000, // 10 seconds timeout
  greetingTimeout: 10000,
  socketTimeout: 10000
});

console.log('\nVerifying SMTP connection...');
transporter.verify((error, success) => {
  if (error) {
    console.error('❌ Connection verification FAILED:', error);
  } else {
    console.log('✅ Server is ready to take our messages!');
    
    console.log('\nSending test email...');
    transporter.sendMail({
      from: `"Test Sender" <${process.env.SMTP_USER}>`,
      to: process.env.SMTP_USER,
      subject: 'Nodemailer Test Email',
      text: 'This is a test email to verify that your Nodemailer configuration is correct.'
    }).then(info => {
      console.log('✅ Test email sent successfully! Message ID:', info.messageId);
      process.exit(0);
    }).catch(err => {
      console.error('❌ Failed to send test email:', err);
      process.exit(1);
    });
  }
});
