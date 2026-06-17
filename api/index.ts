/**
 * Vercel Serverless Function
 * Serves the TanStack Start application
 */

import type { VercelRequest, VercelResponse } from '@vercel/node';

type NitroHandler = (request: Request) => Promise<Response>;

// Store the handler in memory to avoid re-importing
let cachedHandler: ((req: VercelRequest, res: VercelResponse) => Promise<void>) | null = null;

async function getHandler() {
  if (cachedHandler) return cachedHandler;

  try {
    // Import the Nitro server built by TanStack Start
    const { default: nitroHandler } = await import('../dist/server/index.js') as { default: NitroHandler };

    // Wrap the handler for Vercel compatibility
    cachedHandler = async (req: VercelRequest, res: VercelResponse) => {
      // Create a Fetch API Request from Vercel's Node request
      const url = new URL(
        req.url || '/',
        `http://${req.headers.host || 'localhost'}`
      );

      const init: RequestInit = {
        method: req.method,
        headers: req.headers as Record<string, string>,
      };

      // Add body for POST/PUT/PATCH requests
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.body) {
        init.body = req.body;
      }

      const fetchRequest = new Request(url.toString(), init);
      const response = await nitroHandler(fetchRequest);

      // Set response headers and status
      response.headers.forEach((value: string, name: string) => {
        res.setHeader(name, value);
      });

      res.status(response.status);
      res.send(await response.text());
    };

    return cachedHandler;
  } catch (error) {
    console.error('Failed to load server handler:', error);
    throw error;
  }
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  try {
    const h = await getHandler();
    await h(req, res);
  } catch (error) {
    console.error('Server error:', error);
    if (!res.headersSent) {
      res.status(500).json({
        error: 'Internal Server Error',
        message: process.env.NODE_ENV === 'development' ? (error as Error).message : undefined,
      });
    }
  }
}
