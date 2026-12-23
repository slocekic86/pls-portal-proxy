const ALLOWED_ORIGINS = [
    'https://his-syllabus-planner.vercel.app',
    // Add your exact Netlify URLs below (no trailing slash), then set ALLOW_ANY_NETLIFY to false:
    'https://pls-portal.netlify.app',
    'https://cs-9618-quiz-suite.netlify.app',
];

// Temporary compatibility flag so your existing Netlify apps keep working immediately.
// Switch to false once your exact Netlify URLs are listed in ALLOWED_ORIGINS above.
const ALLOW_ANY_NETLIFY = false;

function isOriginAllowed(origin) {
    if (!origin) return false;
    if (ALLOWED_ORIGINS.includes(origin)) return true;

    try {
        const { hostname, protocol } = new URL(origin);
        if (ALLOW_ANY_NETLIFY && protocol === 'https:' && hostname.endsWith('.netlify.app')) {
            return true;
        }
    } catch {
        return false;
    }

    return false;
}

export default async function handler(req, res) {
    const origin = req.headers.origin;

    // 1. Security Check: Verify the request comes from an allowed domain
    if (!isOriginAllowed(origin)) {
        return res.status(403).json({
            error: { message: 'Unauthorized: Requests must originate from a trusted domain.' }
        });
    }

    // 2. Handle CORS dynamically for the verified origin
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'OPTIONS,POST');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');

    // Respond to CORS preflight checks
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: { message: 'Method Not Allowed' } });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        return res.status(500).json({ error: { message: 'Server configuration error: Missing GEMINI_API_KEY.' } });
    }

    // Parse body safely
    let body = req.body;
    if (typeof body === 'string') {
        try {
            body = JSON.parse(body);
        } catch {
            return res.status(400).json({ error: { message: 'Invalid JSON request body.' } });
        }
    }
    if (!body || typeof body !== 'object') {
        return res.status(400).json({ error: { message: 'Request body is required.' } });
    }

    try {
        // Configurable via Vercel env var (GEMINI_MODEL); keeps current default unchanged
        const model = process.env.GEMINI_MODEL || 'gemini-3.6-flash';

        // 3. Compatibility formatting:
        // PLS Staff Portal (report cards) and Syllabus Planner send { prompt: "..." }.
        // Exam Generator sends { contents: [...] }.
        let payload;
        if (body.prompt && !body.contents) {
            payload = {
                contents: [{
                    role: 'user',
                    parts: [{ text: String(body.prompt) }]
                }]
            };
        } else if (Array.isArray(body.contents) && body.contents.length > 0) {
            payload = body;
        } else {
            return res.status(400).json({
                error: { message: 'Request must include either "prompt" or "contents".' }
            });
        }

        // 4. Forward request to Gemini REST API
        const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            }
        );

        // 5. Return upstream response safely
        const rawText = await response.text();
        try {
            const data = JSON.parse(rawText);
            return res.status(response.status).json(data);
        } catch {
            return res.status(response.status).json({
                error: { message: rawText || 'Unexpected response from Gemini API.' }
            });
        }
    } catch (error) {
        console.error('Vercel Proxy Error:', error);
        return res.status(500).json({ error: { message: error.message || 'Internal Server Error' } });
    }
}