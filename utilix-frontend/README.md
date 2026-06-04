# Utilix Frontend

## Setup

1. Copy `.env.example` to `.env` if you want to customize the backend URL.
2. Install dependencies:
   ```bash
   npm.cmd install
   ```
3. Run the dev server:
   ```bash
   npm.cmd run dev
   ```

## Notes

- Uses React 18, Vite, TypeScript, and Tailwind CSS.
- The app reads `VITE_API_BASE_URL` from `.env`.
- Search uses the backend `GET /search` endpoint.
