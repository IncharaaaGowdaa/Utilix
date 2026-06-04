# Utilix Backend

## Setup

1. Copy `.env.example` to `.env` and fill in your credentials.
2. Install dependencies:
   ```bash
   npm.cmd install
   ```
3. Start the server:
   ```bash
   npm.cmd start
   ```

## Endpoints

- `GET /health` — health check
- `POST /verify-and-list` — seller intake and listing creation
- `GET /search?q=...` — semantic buyer search
- `POST /purchase/:id` — Redis-locked purchase checkout

## Notes

- Uses MongoDB Atlas M0 with Mongoose 8.3.1
- Uses Upstash Redis for distributed locks and TTL cache
- Uses Google Gemini via `@google/genai`
