import { buildGeminiRequest } from '../gemini-image-request.utility';

const REF = { base64: 'AAA', mimeType: 'image/png' };

describe('buildGeminiRequest', () => {
  it('keeps the plain text request unchanged when no size is given', () => {
    expect(buildGeminiRequest('a cat')).toEqual({
      contents: [{ parts: [{ text: 'Generate an image: a cat' }] }],
      generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
    });
  });

  it('adds imageConfig for a wide 2K picture', () => {
    const body = buildGeminiRequest('a cat', [], { width: 1920, height: 1080 });
    expect(body.generationConfig.imageConfig).toEqual({ aspectRatio: '16:9', imageSize: '2K' });
  });

  it('sends every reference picture before the text', () => {
    const body = buildGeminiRequest('merge them', [REF, { ...REF, base64: 'BBB' }]);
    const parts = body.contents[0]?.parts ?? [];
    expect(parts).toHaveLength(3);
    expect(parts[0]?.inlineData?.data).toBe('AAA');
    expect(parts[1]?.inlineData?.data).toBe('BBB');
    expect(parts[2]?.text).toContain('merge them');
  });

  it('asks for a reproduction by default and an edit on request', () => {
    const reproduce = buildGeminiRequest('p', [REF]);
    const edit = buildGeminiRequest('p', [REF], { intent: 'edit' });
    expect(reproduce.contents[0]?.parts.at(-1)?.text).toContain('reproduces');
    expect(edit.contents[0]?.parts.at(-1)?.text).toContain('Edit the image');
    expect(edit.systemInstruction?.parts[0]?.text).toContain('editing model');
  });
});
