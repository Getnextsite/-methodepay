// Mail counts as switched on, but goes to a closed local port: nothing leaves.
process.env.SMTP_HOST = '127.0.0.1';
process.env.SMTP_PORT = '9';
