const nodemailer = require("nodemailer");
require("dotenv").config();

const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
    }
});

// Test Gmail connection
if (require.main === module) {
    transporter.verify((error, success) => {
        if (error) {
            console.error("Email connection failed:", error.message);
        } else {
            console.log("Email server is ready!");
        }
    });
}

module.exports = transporter;