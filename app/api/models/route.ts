import { NextRequest, NextResponse } from "next/server";

export const dynamic = 'force-dynamic';

const DEFAULT_GEMINI_MODELS = [
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Recommended)' },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
  { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
  { id: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro' },
  { id: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash' },
];

const DEFAULT_ANTHROPIC_MODELS = [
  { id: 'claude-3-5-sonnet-20241022', label: 'Claude 3.5 Sonnet (Recommended)' },
  { id: 'claude-3-5-haiku-20241022', label: 'Claude 3.5 Haiku' },
  { id: 'claude-3-opus-20240229', label: 'Claude 3 Opus' },
];

const DEFAULT_OPENAI_MODELS = [
  { id: 'gpt-4o', label: 'GPT-4o (Recommended)' },
  { id: 'gpt-4o-mini', label: 'GPT-4o Mini' },
  { id: 'o3-mini', label: 'o3-mini' },
  { id: 'gpt-4-turbo', label: 'GPT-4 Turbo' },
];

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const provider = searchParams.get('provider') || 'local';
    const clientKey = searchParams.get('apiKey') || req.headers.get('x-api-key') || undefined;

    if (provider === 'local') {
      const userApiUrl = (searchParams.get('apiUrl') || '').trim();
      const discoveredModels: { id: string; label: string }[] = [];
      const seenIds = new Set<string>();

      // Candidate endpoints to query
      const candidates: string[] = [];
      if (userApiUrl) {
        const clean = userApiUrl.replace(/\/+$/, '');
        candidates.push(`${clean}/models`);
        if (!clean.endsWith('/v1')) {
          candidates.push(`${clean}/v1/models`);
        }
        candidates.push(`${clean}/api/tags`);
      }

      // Also fallback / probe common local server ports if user endpoint is empty or offline
      candidates.push('http://127.0.0.1:11434/v1/models'); // Ollama OpenAI endpoint
      candidates.push('http://127.0.0.1:11434/api/tags');   // Ollama native endpoint
      candidates.push('http://127.0.0.1:1234/v1/models');  // LM Studio OpenAI endpoint

      for (const endpoint of [...new Set(candidates)]) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 1200);
          const res = await fetch(endpoint, { signal: controller.signal });
          clearTimeout(timer);

          if (res.ok) {
            const json = await res.json();
            // OpenAI format: { data: [{ id: "model-name" }] }
            if (Array.isArray(json.data)) {
              for (const m of json.data) {
                if (m.id && !seenIds.has(m.id)) {
                  seenIds.add(m.id);
                  discoveredModels.push({
                    id: m.id,
                    label: m.id
                  });
                }
              }
            }
            // Ollama native tags format: { models: [{ name: "model-name", details: {...} }] }
            if (Array.isArray(json.models)) {
              for (const m of json.models) {
                const name = m.name || m.model;
                if (name && !seenIds.has(name)) {
                  seenIds.add(name);
                  const param = m.details?.parameter_size ? ` (${m.details.parameter_size})` : '';
                  discoveredModels.push({
                    id: name,
                    label: `${name}${param}`
                  });
                }
              }
            }

            if (discoveredModels.length > 0) {
              break;
            }
          }
        } catch {
          // Continue probing
        }
      }

      if (discoveredModels.length > 0) {
        return NextResponse.json({ data: discoveredModels });
      }

      return NextResponse.json({
        data: [{ id: 'local-model', label: 'Local Model' }]
      });
    }

    if (provider === 'openrouter') {
      try {
        const headers: Record<string, string> = {};
        const openrouterKey = clientKey || process.env.OPENROUTER_API_KEY;
        if (openrouterKey) {
          headers['Authorization'] = `Bearer ${openrouterKey}`;
        }
        const res = await fetch("https://openrouter.ai/api/v1/models", { headers });
        if (res.ok) {
          const json = await res.json();
          const models = json.data?.map((m: any) => ({
            id: m.id,
            label: m.name || m.id
          })) || [];
          if (models.length > 0) return NextResponse.json({ data: models });
        }
      } catch (e) {
        console.warn("OpenRouter models fetch fallback:", e);
      }
      return NextResponse.json({
        data: [
          { id: 'google/gemma-4-31b-it:free', label: 'Gemma 4 31B (Free)' },
          { id: 'anthropic/claude-3.5-sonnet', label: 'Claude 3.5 Sonnet' },
          { id: 'openai/gpt-4o', label: 'GPT-4o' },
          { id: 'meta-llama/llama-3.3-70b-instruct', label: 'Llama 3.3 70B Instruct' },
          { id: 'deepseek/deepseek-chat', label: 'DeepSeek V3' },
          { id: 'deepseek/deepseek-r1', label: 'DeepSeek R1' },
        ]
      });
    }

    if (provider === 'anthropic') {
      const apiKey = clientKey || process.env.ANTHROPIC_API_KEY;
      if (apiKey) {
        try {
          const res = await fetch("https://api.anthropic.com/v1/models", {
            headers: {
              "x-api-key": apiKey,
              "anthropic-version": "2023-06-01"
            }
          });
          if (res.ok) {
            const json = await res.json();
            const models = json.data?.map((m: any) => ({
              id: m.id,
              label: m.display_name || m.name || m.id
            })) || [];
            if (models.length > 0) return NextResponse.json({ data: models });
          }
        } catch (e) {
          console.warn("Anthropic models fetch fallback:", e);
        }
      }
      return NextResponse.json({ data: DEFAULT_ANTHROPIC_MODELS });
    }

    if (provider === 'openai') {
      const apiKey = clientKey || process.env.OPENAI_API_KEY;
      if (apiKey) {
        try {
          const res = await fetch("https://api.openai.com/v1/models", {
            headers: {
              "Authorization": `Bearer ${apiKey}`
            }
          });
          if (res.ok) {
            const json = await res.json();
            const models = (json.data || [])
              .filter((m: any) => m.id.includes('gpt') || m.id.includes('o1') || m.id.includes('o3'))
              .map((m: any) => ({
                id: m.id,
                label: m.id
              }));
            if (models.length > 0) return NextResponse.json({ data: models });
          }
        } catch (e) {
          console.warn("OpenAI models fetch fallback:", e);
        }
      }
      return NextResponse.json({ data: DEFAULT_OPENAI_MODELS });
    }

    if (provider === 'gemini') {
      const apiKey = clientKey || process.env.GEMINI_API_KEY;
      if (apiKey) {
        try {
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
          if (res.ok) {
            const json = await res.json();
            const models = json.models?.map((m: any) => ({
              id: m.name.replace('models/', ''),
              label: m.displayName || m.name.replace('models/', '')
            })) || [];
            if (models.length > 0) return NextResponse.json({ data: models });
          }
        } catch (e) {
          console.warn("Gemini models fetch fallback:", e);
        }
      }
      return NextResponse.json({ data: DEFAULT_GEMINI_MODELS });
    }

    return NextResponse.json({ data: [] });
  } catch (error: any) {
    console.error("Models API Error:", error);
    return NextResponse.json({ error: error.message || error.toString(), data: [] }, { status: 200 });
  }
}
