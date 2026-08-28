import { GoogleGenAI } from "@google/genai";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 300; // 5 minutes max duration for Next.js route handlers
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { model, messages, temperature = 0.7, max_tokens, provider } = body;
    const headerKey = req.headers.get('x-api-key') || undefined;
    const clientKey = body.apiKey || headerKey;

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
