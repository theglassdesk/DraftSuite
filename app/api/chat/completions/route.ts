import { GoogleGenAI } from "@google/genai";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 600; // 10 minutes max duration for local model inference and Next.js route handlers
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { model, messages, temperature = 0.7, max_tokens, provider } = body;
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

      // Configure a 10-minute timeout for local model inference (weights loading + generation)
      const timeoutMs = 600000;
      let isLocalTimedOut = false;
      const timeoutController = new AbortController();
      const timeoutTimer = setTimeout(() => {
        isLocalTimedOut = true;
        timeoutController.abort();
      }, timeoutMs);

      const abortHandler = () => timeoutController.abort();
      if (req.signal) {
        req.signal.addEventListener('abort', abortHandler);
      }

      try {
        const localRes = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(clientKey ? { 'Authorization': `Bearer ${clientKey}` } : {}),
            ...(clientKey ? { 'x-api-key': clientKey } : {})
          },
          body: JSON.stringify({
            model: (model === 'local-model' || !model) ? undefined : model,
            messages,
            temperature,
            ...(max_tokens ? { max_tokens } : {}),
            stream: false
          }),
          signal: timeoutController.signal
        });

        if (!localRes.ok) {
          const errText = await localRes.text();
          let parsedErr = errText;
          try {
            const jsonErr = JSON.parse(errText);
            if (jsonErr.error) {
              parsedErr = typeof jsonErr.error === 'string' ? jsonErr.error : JSON.stringify(jsonErr.error);
            }
          } catch {}

          if (localRes.status === 404 && parsedErr.toLowerCase().includes('not found')) {
            throw new Error(`Model "${model}" was not found on your local AI server (${cleanUrl}). Verify that the model name matches what is loaded in Ollama or LM Studio, or re-scan models in Settings.`);
          }

          throw new Error(`Local model server error (${localRes.status}): ${parsedErr}`);
        }

        const data = await localRes.json();

        // Support standard OpenAI format choices[0].message.content
        if (data.choices?.[0]?.message?.content) {
          return NextResponse.json(data);
        }

        // Support Ollama native message format if returned
        if (data.message?.content) {
          return NextResponse.json({
            choices: [
              {
                message: {
                  role: data.message.role || 'assistant',
                  content: data.message.content
                }
              }
            ]
          });
        }

        return NextResponse.json(data);
      } catch (err: any) {
        const errMsg = err.message || err.toString();
        const errCode = err.code || err.cause?.code;
        const cause = err.cause;
        const causeDetail = cause ? (cause.message || cause.code || String(cause)) : '';

        console.error('[Local Inference Error Details]:', {
          url: cleanUrl,
          message: errMsg,
          code: errCode,
          cause: cause,
        });

        if (errCode === 'ECONNREFUSED' || errMsg.includes('ECONNREFUSED')) {
          throw new Error(`Could not connect to local AI server at ${cleanUrl}. Please make sure your local AI server (e.g. Ollama or LM Studio) is running and listening on this port.`);
        }

        if (
          isLocalTimedOut ||
          errCode === 'ETIMEDOUT' ||
          errMsg.includes('ETIMEDOUT') ||
          err.name === 'TimeoutError' ||
          causeDetail.toLowerCase().includes('timeout') ||
          causeDetail.toLowerCase().includes('headers timeout')
        ) {
          throw new Error(`Connection to local AI server at ${cleanUrl} timed out after 10 minutes (${causeDetail || 'Timeout'}). The model took too long to respond. This can happen if the model is large, running on CPU, or processing a very large context.`);
        }

        if (
          errCode === 'ECONNRESET' ||
          errMsg.includes('ECONNRESET') ||
          causeDetail.includes('ECONNRESET') ||
          causeDetail.toLowerCase().includes('socket closed') ||
          causeDetail.toLowerCase().includes('other side closed')
        ) {
          throw new Error(`The local AI server at ${cleanUrl} closed the connection unexpectedly (ECONNRESET / Socket closed). This typically happens when Ollama or LM Studio crashes or runs out of system memory (OOM) during generation.`);
        }

        if (errMsg === 'fetch failed') {
          const detail = causeDetail ? `: ${causeDetail}` : '';
          throw new Error(`Failed to communicate with local AI server at ${cleanUrl} (fetch failed${detail}). Check that your Ollama/LM Studio process is still running and not blocked.`);
        }

        throw new Error(`Local AI server error at ${cleanUrl}: ${errMsg}${causeDetail ? ` (${causeDetail})` : ''}`);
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
      const filteredMessages = [];
      for (const msg of messages) {
        if (msg.role === 'system') {
          system += msg.content + "\n";
        } else {
          filteredMessages.push({ role: msg.role === 'assistant' ? 'assistant' : 'user', content: msg.content });
        }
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

      const openai = new OpenAI({
        baseURL: "https://openrouter.ai/api/v1",
        apiKey,
      });

      const response: any = await openai.chat.completions.create({
        model: model || "openai/gpt-4o",
        messages: messages,
        temperature: temperature,
        max_tokens: max_tokens || undefined,
      });

      if (response.error) {
        const errDetail = typeof response.error === 'string' ? response.error : JSON.stringify(response.error);
        throw new Error(`OpenRouter error: ${errDetail}`);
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

        throw new Error(`OpenRouter returned an empty response for model '${model}'${extraInfo}. The prompt may have been filtered or the model did not generate output.`);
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
    const contents = [];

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
