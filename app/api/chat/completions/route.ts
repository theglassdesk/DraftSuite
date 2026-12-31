import { GoogleGenAI } from "@google/genai";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import http from "node:http";
import https from "node:https";
import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 1800; // Up to 30 minutes max duration for local model inference
export const dynamic = 'force-dynamic';

type SendSSE = (payload: Record<string, any>) => void;

type LocalHttpResponse = {
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  stream: http.IncomingMessage;
};

/**
 * Performs an HTTP/HTTPS POST request using Node's native http/https modules
 * instead of undici-backed fetch(), avoiding undici's hardcoded 5-minute
 * headersTimeout and bodyTimeout which prematurely abort slow local models.
 */
function postLocalJson(
  endpoint: string,
  headers: Record<string, string>,
  payload: Record<string, any>,
  signal: AbortSignal
): Promise<LocalHttpResponse> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      reject(abortErr);
      return;
    }

    const url = new URL(endpoint);
    const isHttps = url.protocol === 'https:';
    const transport = isHttps ? https : http;
    const bodyBuffer = Buffer.from(JSON.stringify(payload), 'utf-8');

    let settled = false;
    const finish = (fn: () => void) => {
      if (!settled) {
        settled = true;
        fn();
      }
    };

    let activeRes: http.IncomingMessage | null = null;
    const req = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: 'POST',
        headers: {
          ...headers,
          'Content-Length': String(bodyBuffer.byteLength),
        },
        timeout: 0, // Governed solely by the AbortSignal timer
      },
      (res) => {
        activeRes = res;
        res.setTimeout(0);
        res.on('close', () => {
          signal.removeEventListener('abort', onAbort);
        });
        finish(() => {
          resolve({
            statusCode: res.statusCode ?? 500,
            headers: res.headers,
            stream: res,
          });
        });
      }
    );

    req.setTimeout(0);

    const onAbort = () => {
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      req.destroy(abortErr);
      if (activeRes && !activeRes.destroyed) {
        activeRes.destroy(abortErr);
      }
      finish(() => reject(abortErr));
    };

    signal.addEventListener('abort', onAbort, { once: true });

    req.on('error', (err) => {
      signal.removeEventListener('abort', onAbort);
      finish(() => reject(err));
    });

    req.write(bodyBuffer);
    req.end();
  });
}

function readNodeStreamText(stream: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer | string) => {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf-8') : chunk);
    });
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
    stream.on('error', reject);
  });
}

function createSSEResponse(
  producer: (send: SendSSE, sendComment: (comment: string) => void) => Promise<void>
) {
  const encoder = new TextEncoder();
  const readable = new ReadableStream({
    async start(controller) {
      const send: SendSSE = (payload) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };
      const sendComment = (comment: string) => {
        controller.enqueue(encoder.encode(`: ${comment}\n\n`));
      };
      try {
        await producer(send, sendComment);
        controller.enqueue(encoder.encode(`data: [DONE]\n\n`));
      } catch (err: any) {
        const errMsg = err?.message || String(err);
        send({ error: errMsg });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(readable, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
    },
  });
}

async function streamOpenAICompatible(
  client: OpenAI,
  params: { model: string; messages: any; temperature: number; max_tokens?: number },
  send: SendSSE,
  signal?: AbortSignal
) {
  const completion: any = await client.chat.completions.create(
    {
      model: params.model,
      messages: params.messages,
      temperature: params.temperature,
      max_tokens: params.max_tokens || undefined,
      stream: true,
    },
    signal ? { signal } : undefined
  );

  let emittedContent = false;
  let lastFinishReason: string | undefined;
  let lastRefusal: string | undefined;

  for await (const chunk of completion) {
    if (chunk?.error) {
      const errDetail = typeof chunk.error === 'string' ? chunk.error : (chunk.error.message || JSON.stringify(chunk.error));
      throw new Error(`Provider stream error: ${errDetail}`);
    }
    const choice = chunk?.choices?.[0];
    if (choice?.finish_reason) {
      lastFinishReason = choice.finish_reason;
    }
    const delta = choice?.delta;
    if (delta?.refusal) {
      lastRefusal = (lastRefusal || '') + delta.refusal;
    }
    if (delta?.content) {
      emittedContent = true;
      send({ delta: delta.content });
    } else if (delta?.reasoning || delta?.reasoning_content || delta?.thinking || (Array.isArray(delta?.reasoning_details) && delta.reasoning_details.length > 0)) {
      send({ thinking: true });
    }
  }

  if (!emittedContent) {
    const details: string[] = [];
    if (lastFinishReason) details.push(`Finish reason: ${lastFinishReason}`);
    if (lastRefusal) details.push(`Refusal: ${lastRefusal}`);
    const extraInfo = details.length > 0 ? ` (${details.join(', ')})` : '';
    throw new Error(`Model '${params.model}' returned an empty stream${extraInfo}.`);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      model,
      messages,
      temperature = 0.7,
      max_tokens,
      provider,
      stream = false,
      timeoutMs: requestedTimeoutMs,
      disableLocalThinking = false,
    } = body;
    const headerKey = req.headers.get('x-api-key') || undefined;
    const clientKey = body.apiKey || headerKey;

    if (provider === 'local') {
      const localUrl = (body.apiUrl || process.env.LOCAL_API_URL || 'http://127.0.0.1:11434/v1').trim();
      let cleanUrl = localUrl.replace(/\/+$/, '');
      let endpoint: string;
      if (cleanUrl.endsWith('/chat/completions')) {
        endpoint = cleanUrl;
      } else if (cleanUrl.endsWith('/v1')) {
        endpoint = `${cleanUrl}/chat/completions`;
      } else {
        endpoint = `${cleanUrl}/v1/chat/completions`;
      }

      // Honor caller's configured timeout (clamped 30s..30m), defaulting to 10 minutes
      const parsedTimeout = typeof requestedTimeoutMs === 'number' && Number.isFinite(requestedTimeoutMs)
        ? requestedTimeoutMs
        : 600000;
      const timeoutMs = Math.max(30000, Math.min(1800000, parsedTimeout));
      const timeoutMinutes = Math.max(1, Math.round(timeoutMs / 60000));

      const localHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(clientKey ? { 'Authorization': `Bearer ${clientKey}` } : {}),
        ...(clientKey ? { 'x-api-key': clientKey } : {}),
      };

      const isLikelyOllama =
        cleanUrl.includes(':11434') ||
        cleanUrl.includes('/api/chat') ||
        cleanUrl.includes('/api/generate');

      const ollamaNativeChatEndpoint = (() => {
        const base = cleanUrl
          .replace(/\/v1\/chat\/completions$/i, '')
          .replace(/\/chat\/completions$/i, '')
          .replace(/\/api\/chat$/i, '')
          .replace(/\/v1$/i, '');
        return `${base}/api/chat`;
      })();

      const buildOllamaNativePayload = (disableThinking: boolean): Record<string, any> => ({
        model: (model === 'local-model' || !model) ? undefined : model,
        messages,
        stream: true,
        ...(disableThinking ? { think: false } : {}),
        options: {
          temperature,
          ...(max_tokens ? { num_predict: max_tokens } : {}),
        },
      });

      const buildLocalPayload = (thinkingMode: 'full' | 'reasoning_only' | 'none'): Record<string, any> => ({
        model: (model === 'local-model' || !model) ? undefined : model,
        messages,
        temperature,
        ...(max_tokens ? { max_tokens } : {}),
        ...(thinkingMode === 'full'
          ? {
              reasoning_effort: 'none',
              chat_template_kwargs: { enable_thinking: false },
            }
          : thinkingMode === 'reasoning_only'
          ? { reasoning_effort: 'none' }
          : {}),
        // Always stream internally from the local server so headers arrive as soon as
        // prompt evaluation completes instead of buffering the entire generation.
        stream: true,
      });

      const formatLocalError = (err: any, isLocalTimedOut: boolean): Error => {
        const errMsg = err?.message || String(err);
        const errCode = err?.code || err?.cause?.code;
        const cause = err?.cause;
        const causeDetail = cause ? (cause.message || cause.code || String(cause)) : '';

        console.error('[Local Inference Error Details]:', {
          url: cleanUrl,
          message: errMsg,
          code: errCode,
          cause,
        });

        if (errCode === 'ECONNREFUSED' || errMsg.includes('ECONNREFUSED')) {
          return new Error(`Could not connect to local AI server at ${cleanUrl}. Please make sure your local AI server (e.g. Ollama or LM Studio) is running and listening on this port.`);
        }

        if (
          isLocalTimedOut ||
          errCode === 'ETIMEDOUT' ||
          errMsg.includes('ETIMEDOUT') ||
          err?.name === 'TimeoutError' ||
          causeDetail.toLowerCase().includes('timeout') ||
          causeDetail.toLowerCase().includes('headers timeout')
        ) {
          return new Error(`Connection to local AI server at ${cleanUrl} timed out after ${timeoutMinutes} minute(s) (${causeDetail || 'Timeout'}). The model took too long to respond. Try increasing Request Timeout Limit in Settings, enabling "Skip thinking/reasoning for local models", or using a smaller context.`);
        }

        if (
          errCode === 'ECONNRESET' ||
          errMsg.includes('ECONNRESET') ||
          causeDetail.includes('ECONNRESET') ||
          causeDetail.toLowerCase().includes('socket closed') ||
          causeDetail.toLowerCase().includes('other side closed')
        ) {
          return new Error(`The local AI server at ${cleanUrl} closed the connection unexpectedly (ECONNRESET / Socket closed). This typically happens when Ollama or LM Studio crashes or runs out of system memory (OOM) during generation.`);
        }

        if (err?.name === 'AbortError') {
          return new Error('Request cancelled.');
        }

        return new Error(`Local AI server error at ${cleanUrl}: ${errMsg}${causeDetail ? ` (${causeDetail})` : ''}`);
      };

      const openLocalStream = async (signal: AbortSignal): Promise<LocalHttpResponse> => {
        const tryDisableThinking = Boolean(disableLocalThinking);

        // For Ollama with Skip Thinking enabled, call Ollama's native /api/chat with `think: false`
        // directly so Qwen 3 / Qwen 3.5 / DeepSeek-R1 reliably skip chain-of-thought across all Ollama versions.
        if (tryDisableThinking && isLikelyOllama) {
          const ollamaRes = await postLocalJson(
            ollamaNativeChatEndpoint,
            localHeaders,
            buildOllamaNativePayload(true),
            signal
          );
          if (ollamaRes.statusCode >= 200 && ollamaRes.statusCode < 300) {
            return ollamaRes;
          }
          // If this wasn't Ollama or /api/chat rejected `think`, drain and fall back to /v1/chat/completions
          const ollamaErrText = await readNodeStreamText(ollamaRes.stream);
          console.warn(
            `[Local Inference] Ollama native /api/chat (${ollamaRes.statusCode}) fell back to OpenAI endpoint:`,
            ollamaErrText.slice(0, 200)
          );
        }

        let res = await postLocalJson(
          endpoint,
          localHeaders,
          buildLocalPayload(tryDisableThinking ? 'full' : 'none'),
          signal
        );

        // If a strict local server rejects chat_template_kwargs or reasoning_effort with HTTP 400, step down gracefully
        if (res.statusCode === 400 && tryDisableThinking) {
          const errText = await readNodeStreamText(res.stream);
          const lower = errText.toLowerCase();
          if (
            lower.includes('chat_template_kwargs') ||
            lower.includes('reasoning_effort') ||
            lower.includes('unknown') ||
            lower.includes('unsupported') ||
            lower.includes('invalid') ||
            lower.includes('extra_forbidden')
          ) {
            console.warn('[Local Inference] Server rejected full thinking-off fields; retrying with reasoning_effort only.');
            res = await postLocalJson(endpoint, localHeaders, buildLocalPayload('reasoning_only'), signal);
            if (res.statusCode === 400) {
              const errText2 = await readNodeStreamText(res.stream);
              const lower2 = errText2.toLowerCase();
              if (
                lower2.includes('reasoning_effort') ||
                lower2.includes('unknown') ||
                lower2.includes('unsupported') ||
                lower2.includes('invalid') ||
                lower2.includes('extra_forbidden')
              ) {
                console.warn('[Local Inference] Server rejected reasoning_effort; retrying without thinking flags.');
                res = await postLocalJson(endpoint, localHeaders, buildLocalPayload('none'), signal);
              } else {
                let parsedErr = errText2;
                try {
                  const jsonErr = JSON.parse(errText2);
                  if (jsonErr.error) {
                    parsedErr = typeof jsonErr.error === 'string' ? jsonErr.error : JSON.stringify(jsonErr.error);
                  }
                } catch {}
                throw new Error(`Local model server error (400): ${parsedErr}`);
              }
            }
          } else {
            let parsedErr = errText;
            try {
              const jsonErr = JSON.parse(errText);
              if (jsonErr.error) {
                parsedErr = typeof jsonErr.error === 'string' ? jsonErr.error : JSON.stringify(jsonErr.error);
              }
            } catch {}
            throw new Error(`Local model server error (400): ${parsedErr}`);
          }
        }

        if (res.statusCode < 200 || res.statusCode >= 300) {
          const errText = await readNodeStreamText(res.stream);
          let parsedErr = errText;
          try {
            const jsonErr = JSON.parse(errText);
            if (jsonErr.error) {
              parsedErr = typeof jsonErr.error === 'string' ? jsonErr.error : JSON.stringify(jsonErr.error);
            }
          } catch {}

          if (res.statusCode === 404 && parsedErr.toLowerCase().includes('not found')) {
            throw new Error(`Model "${model}" was not found on your local AI server (${cleanUrl}). Verify that the model name matches what is loaded in Ollama or LM Studio, or re-scan models in Settings.`);
          }

          throw new Error(`Local model server error (${res.statusCode}): ${parsedErr}`);
        }

        return res;
      };

      const consumeLocalStream = async (
        localRes: LocalHttpResponse,
        onDelta: (text: string) => void,
        onThinking?: () => void
      ): Promise<{ content: string; reasoning: string }> => {
        const contentType = String(localRes.headers['content-type'] || '').toLowerCase();

        // Fallback if a local server ignores stream:true and responds with plain JSON
        if (contentType.includes('application/json')) {
          const rawJson = await readNodeStreamText(localRes.stream);
          const data = JSON.parse(rawJson);
          const msg = data?.choices?.[0]?.message || data?.message;
          const content = msg?.content || '';
          const reasoning = msg?.reasoning || msg?.thinking || msg?.reasoning_content || '';
          if (content) onDelta(content);
          return { content, reasoning };
        }

        let content = '';
        let reasoning = '';
        let buffer = '';
        const decoder = new TextDecoder();

        const processLine = (rawLine: string) => {
          const line = rawLine.trim();
          if (!line || line.startsWith(':')) return;
          const payloadStr = line.startsWith('data:') ? line.slice(5).trim() : line;
          if (!payloadStr || payloadStr === '[DONE]') return;
          let parsed: any;
          try {
            parsed = JSON.parse(payloadStr);
          } catch {
            // ignore partial/non-JSON lines
            return;
          }
          if (parsed?.error) {
            const errDetail =
              typeof parsed.error === 'string'
                ? parsed.error
                : parsed.error.message || JSON.stringify(parsed.error);
            throw new Error(`Local model server error: ${errDetail}`);
          }
          const deltaObj = parsed?.choices?.[0]?.delta;
          const textDelta = deltaObj?.content ?? parsed?.message?.content;
          const thinkingDelta =
            deltaObj?.reasoning ??
            deltaObj?.thinking ??
            deltaObj?.reasoning_content ??
            parsed?.message?.thinking ??
            parsed?.message?.reasoning;

          if (textDelta) {
            content += textDelta;
            onDelta(textDelta);
          } else if (thinkingDelta) {
            reasoning += thinkingDelta;
            onThinking?.();
          }
        };

        for await (const chunk of localRes.stream) {
          buffer += decoder.decode(typeof chunk === 'string' ? Buffer.from(chunk, 'utf-8') : chunk, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const rawLine of lines) {
            processLine(rawLine);
          }
        }
        buffer += decoder.decode();
        if (buffer.trim()) {
          processLine(buffer);
        }

        return { content, reasoning };
      };

      // Streaming mode: open the SSE response immediately and send periodic keepalives
      // so long prefill/thinking periods on local models never trip intermediate timeouts.
      if (stream) {
        return createSSEResponse(async (send, sendComment) => {
          let isLocalTimedOut = false;
          const timeoutController = new AbortController();
          const timeoutTimer = setTimeout(() => {
            isLocalTimedOut = true;
            timeoutController.abort();
          }, timeoutMs);

          const abortHandler = () => timeoutController.abort();
          if (req.signal) {
            if (req.signal.aborted) {
              timeoutController.abort();
            } else {
              req.signal.addEventListener('abort', abortHandler);
            }
          }

          const keepaliveTimer = setInterval(() => {
            try {
              sendComment('keepalive');
            } catch {}
          }, 15000);

          try {
            const localRes = await openLocalStream(timeoutController.signal);
            const { content, reasoning } = await consumeLocalStream(
              localRes,
              (delta) => send({ delta }),
              () => send({ thinking: true })
            );

            // If a reasoning model emitted only thinking tokens and no content, surface a clear error
            if (!content.trim() && reasoning.trim()) {
              throw new Error(`Model '${model}' spent its response in thinking/reasoning mode and returned no final content. Try enabling "Skip thinking/reasoning for local models" in Settings or increasing max tokens.`);
            }
          } catch (err: any) {
            // Re-throw formatted errors without double-wrapping already-formatted HTTP errors
            if (
              err?.message?.startsWith('Model "') ||
              err?.message?.startsWith('Model \'') ||
              err?.message?.startsWith('Local model server error')
            ) {
              throw err;
            }
            throw formatLocalError(err, isLocalTimedOut);
          } finally {
            clearInterval(keepaliveTimer);
            clearTimeout(timeoutTimer);
            if (req.signal) {
              req.signal.removeEventListener('abort', abortHandler);
            }
          }
        });
      }

      // Non-streaming caller: still stream internally from Ollama/LM Studio to avoid
      // headersTimeout during long generations, then return standard OpenAI JSON.
      let isLocalTimedOut = false;
      const timeoutController = new AbortController();
      const timeoutTimer = setTimeout(() => {
        isLocalTimedOut = true;
        timeoutController.abort();
      }, timeoutMs);

      const abortHandler = () => timeoutController.abort();
      if (req.signal) {
        if (req.signal.aborted) {
          timeoutController.abort();
        } else {
          req.signal.addEventListener('abort', abortHandler);
        }
      }

      try {
        const localRes = await openLocalStream(timeoutController.signal);
        const { content, reasoning } = await consumeLocalStream(localRes, () => {});
        const finalContent = content.trim() ? content : reasoning;

        return NextResponse.json({
          choices: [
            {
              message: {
                role: 'assistant',
                content: finalContent,
              },
            },
          ],
        });
      } catch (err: any) {
        if (
          err?.message?.startsWith('Model "') ||
          err?.message?.startsWith('Local model server error')
        ) {
          throw err;
        }
        throw formatLocalError(err, isLocalTimedOut);
      } finally {
        clearTimeout(timeoutTimer);
        if (req.signal) {
          req.signal.removeEventListener('abort', abortHandler);
        }
      }
    }

    if (provider === 'anthropic') {
      const apiKey = clientKey || process.env.ANTHROPIC_API_KEY;
      if (!apiKey) {
        throw new Error("Anthropic API key is missing. Please add your key in Settings or your .env file (ANTHROPIC_API_KEY).");
      }
      
      const anthropic = new Anthropic({ apiKey });
      // Extract system message
      let system = "";
      const filteredMessages: any[] = [];
      for (const msg of messages) {
        if (msg.role === 'system') {
          system += msg.content + "\n";
        } else {
          filteredMessages.push({ role: msg.role === 'assistant' ? 'assistant' : 'user', content: msg.content });
        }
      }

      if (stream) {
        return createSSEResponse(async (send) => {
          const anthropicStream = await anthropic.messages.create(
            {
              model: model || "claude-3-5-sonnet-20241022",
              system: system || undefined,
              messages: filteredMessages as any,
              temperature: temperature,
              max_tokens: max_tokens || 8000,
              stream: true,
            },
            req.signal ? { signal: req.signal } : undefined
          );

          for await (const event of anthropicStream as any) {
            if (event?.type === 'content_block_delta' && event?.delta?.type === 'text_delta' && event.delta.text) {
              send({ delta: event.delta.text });
            }
          }
        });
      }

      const response = await anthropic.messages.create({
        model: model || "claude-3-5-sonnet-20241022",
        system: system || undefined,
        messages: filteredMessages as any,
        temperature: temperature,
        max_tokens: max_tokens || 8000, // Anthropic requires max_tokens
      });

      const textContent = (response.content || [])
        .filter((block: any) => block.type === 'text')
        .map((block: any) => block.text)
        .join('\n');

      if (!textContent || !textContent.trim()) {
        const stopReason = response.stop_reason;
        const extraInfo = stopReason ? ` (Stop reason: ${stopReason})` : '';
        throw new Error(`Anthropic returned an empty response for model '${model}'${extraInfo}.`);
      }

      return NextResponse.json({
        choices: [
          {
            message: {
              role: 'assistant',
              content: textContent
            }
          }
        ]
      });
    }

    if (provider === 'openrouter') {
      const apiKey = clientKey || process.env.OPENROUTER_API_KEY;
      if (!apiKey) {
        throw new Error("OpenRouter API key is missing. Please add your key in Settings or your .env file (OPENROUTER_API_KEY).");
      }

      const openrouterModel = model || "openai/gpt-4o";
      const parsedTimeout = typeof requestedTimeoutMs === 'number' && Number.isFinite(requestedTimeoutMs)
        ? requestedTimeoutMs
        : 600000;
      const inactivityTimeoutMs = Math.max(30000, Math.min(1800000, parsedTimeout));
      const maxTotalTimeoutMs = 1800000; // 30 minutes hard ceiling (matches maxDuration)
      const timeoutMinutes = Math.max(1, Math.round(inactivityTimeoutMs / 60000));

      const openrouterEndpoint = "https://openrouter.ai/api/v1/chat/completions";
      const openrouterHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://www.draftsuiteapp.com',
        'X-Title': 'DraftSuite',
      };
      const openrouterPayload: Record<string, any> = {
        model: openrouterModel,
        messages,
        temperature,
        ...(max_tokens ? { max_tokens } : {}),
        // Always stream internally from OpenRouter via native https.request to bypass
        // Node undici's 5-minute headersTimeout/bodyTimeout on slow reasoning models.
        stream: true,
      };

      const openOpenRouterStream = async (signal: AbortSignal): Promise<LocalHttpResponse> => {
        const res = await postLocalJson(openrouterEndpoint, openrouterHeaders, openrouterPayload, signal);
        if (res.statusCode < 200 || res.statusCode >= 300) {
          const errText = await readNodeStreamText(res.stream);
          let parsedErr = errText;
          try {
            const jsonErr = JSON.parse(errText);
            if (jsonErr?.error) {
              parsedErr = typeof jsonErr.error === 'string'
                ? jsonErr.error
                : (jsonErr.error.message || JSON.stringify(jsonErr.error));
            }
          } catch {}
          throw new Error(`OpenRouter error (${res.statusCode}): ${parsedErr}`);
        }
        return res;
      };

      const consumeOpenRouterStream = async (
        orRes: LocalHttpResponse,
        onDelta: (text: string) => void,
        onThinking?: () => void
      ): Promise<{ content: string; reasoning: string; finishReason?: string; refusal?: string }> => {
        const contentType = String(orRes.headers['content-type'] || '').toLowerCase();
        if (contentType.includes('application/json')) {
          const rawJson = await readNodeStreamText(orRes.stream);
          const data = JSON.parse(rawJson);
          if (data?.error) {
            const errDetail = typeof data.error === 'string' ? data.error : (data.error.message || JSON.stringify(data.error));
            throw new Error(`OpenRouter error: ${errDetail}`);
          }
          const choice = data?.choices?.[0];
          const msg = choice?.message;
          const content = msg?.content || '';
          const reasoning = msg?.reasoning || msg?.reasoning_content || msg?.thinking || '';
          if (content) onDelta(content);
          return { content, reasoning, finishReason: choice?.finish_reason, refusal: msg?.refusal };
        }

        let content = '';
        let reasoning = '';
        let finishReason: string | undefined;
        let refusal: string | undefined;
        let buffer = '';
        const decoder = new TextDecoder();

        const processLine = (rawLine: string) => {
          const line = rawLine.trim();
          if (!line || line.startsWith(':')) return;
          const payloadStr = line.startsWith('data:') ? line.slice(5).trim() : line;
          if (!payloadStr || payloadStr === '[DONE]') return;
          let parsed: any;
          try {
            parsed = JSON.parse(payloadStr);
          } catch {
            return;
          }
          if (parsed?.error) {
            const errDetail = typeof parsed.error === 'string'
              ? parsed.error
              : (parsed.error.message || JSON.stringify(parsed.error));
            throw new Error(`OpenRouter error: ${errDetail}`);
          }
          const choice = parsed?.choices?.[0];
          if (choice?.finish_reason) {
            finishReason = choice.finish_reason;
          }
          const deltaObj = choice?.delta;
          if (deltaObj?.refusal) {
            refusal = (refusal || '') + deltaObj.refusal;
          }
          const textDelta = deltaObj?.content;
          const thinkingDelta =
            deltaObj?.reasoning ??
            deltaObj?.reasoning_content ??
            deltaObj?.thinking;
          const hasReasoningDetails = Array.isArray(deltaObj?.reasoning_details) && deltaObj.reasoning_details.length > 0;

          if (textDelta) {
            content += textDelta;
            onDelta(textDelta);
          } else if (thinkingDelta || hasReasoningDetails) {
            if (typeof thinkingDelta === 'string') {
              reasoning += thinkingDelta;
            }
            onThinking?.();
          }
        };

        for await (const chunk of orRes.stream) {
          buffer += decoder.decode(typeof chunk === 'string' ? Buffer.from(chunk, 'utf-8') : chunk, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const rawLine of lines) {
            processLine(rawLine);
          }
        }
        buffer += decoder.decode();
        if (buffer.trim()) {
          processLine(buffer);
        }

        return { content, reasoning, finishReason, refusal };
      };

      const runOpenRouterWithTimeouts = async (
        onDelta: (text: string) => void,
        onThinking?: () => void
      ) => {
        let isTimedOut = false;
        const timeoutController = new AbortController();
        let inactivityTimer: NodeJS.Timeout | null = null;
        const resetInactivityTimer = () => {
          if (inactivityTimer) clearTimeout(inactivityTimer);
          inactivityTimer = setTimeout(() => {
            isTimedOut = true;
            timeoutController.abort();
          }, inactivityTimeoutMs);
        };
        const maxTotalTimer = setTimeout(() => {
          isTimedOut = true;
          timeoutController.abort();
        }, maxTotalTimeoutMs);

        resetInactivityTimer();

        const abortHandler = () => timeoutController.abort();
        if (req.signal) {
          if (req.signal.aborted) {
            timeoutController.abort();
          } else {
            req.signal.addEventListener('abort', abortHandler);
          }
        }

        try {
          const orRes = await openOpenRouterStream(timeoutController.signal);
          return await consumeOpenRouterStream(
            orRes,
            (delta) => {
              resetInactivityTimer();
              onDelta(delta);
            },
            () => {
              resetInactivityTimer();
              onThinking?.();
            }
          );
        } catch (err: any) {
          if (isTimedOut) {
            throw new Error(`OpenRouter request for '${openrouterModel}' timed out after ${timeoutMinutes} minute(s) of inactivity. Reasoning models can take several minutes before outputting text — try increasing the Request Timeout Limit in Settings or using a faster model.`);
          }
          if (err?.name === 'AbortError') {
            throw new Error('Request cancelled.');
          }
          throw err;
        } finally {
          if (inactivityTimer) clearTimeout(inactivityTimer);
          clearTimeout(maxTotalTimer);
          if (req.signal) {
            req.signal.removeEventListener('abort', abortHandler);
          }
        }
      };

      if (stream) {
        return createSSEResponse(async (send, sendComment) => {
          const keepaliveTimer = setInterval(() => {
            try {
              sendComment('keepalive');
            } catch {}
          }, 15000);

          try {
            const { content, finishReason, refusal } = await runOpenRouterWithTimeouts(
              (delta) => send({ delta }),
              () => send({ thinking: true })
            );

            if (!content.trim()) {
              const details: string[] = [];
              if (finishReason) details.push(`Finish reason: ${finishReason}`);
              if (refusal) details.push(`Refusal: ${refusal}`);
              const extraInfo = details.length > 0 ? ` (${details.join(', ')})` : '';
              throw new Error(`OpenRouter model '${openrouterModel}' returned an empty stream${extraInfo}.`);
            }
          } finally {
            clearInterval(keepaliveTimer);
          }
        });
      }

      const { content, reasoning, finishReason, refusal } = await runOpenRouterWithTimeouts(() => {});
      const textContent = content.trim() ? content : reasoning;

      if (!textContent || !textContent.trim()) {
        const details: string[] = [];
        if (finishReason) details.push(`Finish reason: ${finishReason}`);
        if (refusal) details.push(`Refusal: ${refusal}`);
        const extraInfo = details.length > 0 ? ` (${details.join(', ')})` : '';
        throw new Error(`OpenRouter returned an empty response for model '${openrouterModel}'${extraInfo}. The prompt may have been filtered or the model did not generate output.`);
      }

      return NextResponse.json({
        choices: [
          {
            message: {
              role: 'assistant',
              content: textContent
            }
          }
        ]
      });
    }

    if (provider === 'openai') {
      const apiKey = clientKey || process.env.OPENAI_API_KEY;
      if (!apiKey) {
        throw new Error("OpenAI API key is missing. Please add your key in Settings or your .env file (OPENAI_API_KEY).");
      }

      const openai = new OpenAI({
        apiKey,
      });

      if (stream) {
        return createSSEResponse((send) =>
          streamOpenAICompatible(
            openai,
            {
              model: model || "gpt-4o",
              messages,
              temperature,
              max_tokens,
            },
            send,
            req.signal
          )
        );
      }

      const response: any = await openai.chat.completions.create({
        model: model || "gpt-4o",
        messages: messages,
        temperature: temperature,
        max_tokens: max_tokens || undefined,
      });

      if (response.error) {
        const errDetail = typeof response.error === 'string' ? response.error : JSON.stringify(response.error);
        throw new Error(`OpenAI error: ${errDetail}`);
      }

      const choice = response.choices?.[0];
      const messageObj = choice?.message;
      let textContent = messageObj?.content || messageObj?.reasoning || messageObj?.thinking || '';

      if (!textContent || !textContent.trim()) {
        const finishReason = choice?.finish_reason;
        const refusal = messageObj?.refusal;
        let details = [];
        if (finishReason) details.push(`Finish reason: ${finishReason}`);
        if (refusal) details.push(`Refusal: ${refusal}`);
        const extraInfo = details.length > 0 ? ` (${details.join(', ')})` : '';

        throw new Error(`OpenAI returned an empty response for model '${model}'${extraInfo}.`);
      }

      return NextResponse.json({
        choices: [
          {
            message: {
              role: 'assistant',
              content: textContent
            }
          }
        ]
      });
    }

    // Default to Gemini
    const geminiKey = clientKey || process.env.GEMINI_API_KEY;
    if (!geminiKey) {
      throw new Error("Google Gemini API key is missing. Please add your key in Settings or your .env file (GEMINI_API_KEY).");
    }

    const ai = new GoogleGenAI({ apiKey: geminiKey });
    
    // Convert OpenAI messages format to Gemini format
    let systemInstruction = "";
    const contents: any[] = [];

    for (const msg of messages) {
      if (msg.role === 'system') {
        systemInstruction += msg.content + "\n";
      } else if (msg.role === 'user' || msg.role === 'assistant') {
        contents.push({
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: msg.content }]
        });
      }
    }

    if (stream) {
      return createSSEResponse(async (send) => {
        const geminiStream = await ai.models.generateContentStream({
          model: (model === 'local-model' || !model) ? 'gemini-2.5-flash' : model,
          contents: contents,
          config: {
            systemInstruction: systemInstruction || undefined,
            temperature: temperature,
            maxOutputTokens: max_tokens || undefined,
          }
        });

        for await (const chunk of geminiStream as any) {
          if (chunk?.text) {
            send({ delta: chunk.text });
          }
        }
      });
    }

    const response: any = await ai.models.generateContent({
      model: (model === 'local-model' || !model) ? 'gemini-2.5-flash' : model,
      contents: contents,
      config: {
        systemInstruction: systemInstruction || undefined,
        temperature: temperature,
        maxOutputTokens: max_tokens || undefined,
      }
    });

    const textContent = response.text || '';

    if (!textContent || !textContent.trim()) {
      const candidate = response.candidates?.[0];
      const finishReason = candidate?.finishReason;
      const extraInfo = finishReason ? ` (Finish reason: ${finishReason})` : '';
      throw new Error(`Gemini returned an empty response for model '${model || 'gemini-2.5-flash'}'${extraInfo}.`);
    }

    return NextResponse.json({
      choices: [
        {
          message: {
            role: 'assistant',
            content: textContent
          }
        }
      ]
    });
  } catch (error: any) {
    console.error("API Error:", error);
    return NextResponse.json({ error: error.message || error.toString() }, { status: 500 });
  }
}
