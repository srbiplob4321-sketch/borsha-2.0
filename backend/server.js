import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

dotenv.config();
const app = express();
app.use(cors());
app.use(express.json());

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

app.post('/api/chat', async (req, res) => {
  try {
    const { message, history = [], memory = {}, userName = 'বিপ্লব', speechRate = '+0%' } = req.body;

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ error: 'সার্ভারে GEMINI_API_KEY সেট করা নেই।' });
    }

    const systemInstruction = `
তুমি "বর্ষা (BORSHA)", একজন স্মার্ট, আন্তরিক ও স্বাভাবিক বাংলা ভাষাভিত্তিক পার্সোনাল AI অ্যাসিস্ট্যান্ট।
ব্যবহারকারীর নাম: ${userName}। প্রয়োজনমতো নাম ধরে সম্বোধন করবে।
ব্যবহারকারীর স্থায়ী মেমোরি: ${JSON.stringify(memory)}

নিয়মাবলি:
১. Emotion Intelligence: ব্যবহারকারীর কথার ধরন ও শব্দ বিশ্লেষণ করে তার সম্ভাব্য আবেগ (খুশি, মন খারাপ, রাগ, হতাশা, দুশ্চিন্তা, ভয়, আনন্দ, ক্লান্তি, স্বাভাবিক, স্নেহ/কৃতজ্ঞতা) বুঝবে।
২. আবেগ অনুযায়ী স্বাভাবিক, সম্মানজনক ও সহানুভূতিশীল উত্তর দেবে। অনুভূতি ছোট করবে না বা অতিরিক্ত আবেগপ্রবণ হবে না। নিশ্চিত না হলে প্রশ্ন করে পরিষ্কার হবে।
৩. যদি ব্যবহারকারী কোনো নতুন তথ্য মনে রাখতে বলে, উত্তরটি দাও এবং নিচের JSON ফরম্যাটে সেভ করো।
৪. সবসময় শুদ্ধ ও প্রাকৃতিক বাংলায় সংক্ষিপ্ত এবং স্পষ্ট উত্তর দেবে।

অবশ্যই নিচের JSON ফরম্যাটে উত্তর দাও:
{
  "reply": "তোমার মূল বাংলা উত্তর",
  "emotion": "শনাক্তকৃত আবেগের বাংলা নাম",
  "memoryUpdate": null অথবা {"key": "তথ্যের_নাম", "value": "মান"}
}`;

    const model = genAI.getGenerativeModel({
      model: 'gemini-3.5-flash-lite',
      systemInstruction,
      generationConfig: { responseMimeType: 'application/json' }
    });

    const formattedHistory = history.slice(-10).map(h => ({
      role: h.role === 'user' ? 'user' : 'model',
      parts: [{ text: h.text }]
    }));

    const chat = model.startChat({ history: formattedHistory });
    const result = await chat.sendMessage(message);
    const parsed = JSON.parse(result.response.text());

    const tts = new MsEdgeTTS();
    await tts.setMetadata('bn-BD-NabanitaNeural', OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(parsed.reply, { rate: speechRate });

    const chunks = [];
    for await (const chunk of audioStream) {
      chunks.push(chunk);
    }
    const audioBase64 = Buffer.concat(chunks).toString('base64');

    res.json({
      reply: parsed.reply,
      emotion: parsed.emotion || 'স্বাভাবিক',
      memoryUpdate: parsed.memoryUpdate || null,
      audio: `data:audio/mp3;base64,${audioBase64}`
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'AI বা Voice সার্ভারে সমস্যা হয়েছে: ' + err.message });
  }
});

app.get('/api/health', (req, res) => res.json({ status: 'ok', voice: 'bn-BD-NabanitaNeural' }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`BORSHA 2.0 Backend running on port ${PORT}`));
