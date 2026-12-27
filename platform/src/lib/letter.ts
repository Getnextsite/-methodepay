/** The plain email MethodePay sends about an account. */
export const letter = (title: string, text: string, button?: { label: string; url: string }, small?: string) => `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f6f8;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#101828">
<table role="presentation" width="100%"><tr><td align="center"><table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border:1px solid #e4e7ec;border-radius:16px"><tr><td style="padding:28px">
<h2 style="margin:0 0 8px;font-size:18px">${title}</h2>
<p style="margin:0;color:#475467;font-size:14px;line-height:1.6">${text}</p>
${button ? `<p style="margin:22px 0 0"><a href="${button.url}" style="display:inline-block;background:#0f3b33;color:#ffffff;padding:11px 18px;border-radius:10px;text-decoration:none;font-weight:700;font-size:14px">${button.label}</a></p>` : ''}
${small ? `<p style="margin:18px 0 0;color:#667085;font-size:12px;line-height:1.6">${small}</p>` : ''}
</td></tr></table></td></tr></table></body></html>`;
