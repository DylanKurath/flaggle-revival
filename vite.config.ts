import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function maskOverrideApiPlugin(): Plugin {
  return {
    name: 'mask-override-api',
    configureServer(server) {
      server.middlewares.use('/api/save-mask-override', async (req, res, next) => {
        if (req.method !== 'POST') return next();
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.from(chunk));
          }
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            code: string;
            overrides: Record<string, string>;
          };

          const code = String(body.code || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
          if (!code) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'Invalid flag code' }));
            return;
          }

          const overridesPath = path.resolve(process.cwd(), 'src/data/maskOverrides.json');
          const allOverrides = fs.existsSync(overridesPath)
            ? JSON.parse(fs.readFileSync(overridesPath, 'utf8'))
            : {};

          const cleaned: Record<string, string> = {};
          for (const [hex, colorId] of Object.entries(body.overrides || {})) {
            if (typeof colorId === 'string' && colorId.length > 0) {
              cleaned[hex.toUpperCase()] = colorId;
            }
          }

          if (Object.keys(cleaned).length > 0) {
            allOverrides[code] = cleaned;
          } else {
            delete allOverrides[code];
          }

          fs.writeFileSync(overridesPath, JSON.stringify(allOverrides, null, 2));

          // Dynamically import generator to regenerate this flag's PNG mask & flags.json
          const genPath = './scripts/generate-flags.mjs';
          const genModule = (await import(/* @vite-ignore */ genPath)) as {
            regenerateSingleFlag: (
              code: string,
              overrides: Record<string, string> | null
            ) => Promise<{ colorRatios: unknown[]; sourceColors: unknown[] }>;
          };
          const result = await genModule.regenerateSingleFlag(
            code,
            Object.keys(cleaned).length > 0 ? cleaned : null
          );

          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              ok: true,
              code,
              colors: result.colorRatios,
              sourceColors: result.sourceColors,
              overrides: allOverrides,
            })
          );
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: String(err) }));
        }
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), maskOverrideApiPlugin()],
});
