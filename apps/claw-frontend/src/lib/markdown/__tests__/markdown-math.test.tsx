import { render, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { MarkdownRenderer } from '@/lib/markdown/markdown-renderer';
import { prepareMarkdownMath, preparePublicMath } from '@/utilities/markdown-math.utility';

async function drawn(content: string): Promise<HTMLElement> {
  const { container } = render(<MarkdownRenderer content={content} />);
  await waitFor(() => expect(container.querySelector('.katex')).not.toBeNull());
  return container;
}

describe('prepareMarkdownMath', () => {
  it.each(['$E = mc^2$', 'sum $a_1$ and $b$.', '$$\n\\int x\n$$'])('keeps maths %s', (source) => {
    expect(prepareMarkdownMath(source)).toEqual({ markdown: source, hasMath: true });
  });

  it('escapes prices so they stay money', () => {
    expect(prepareMarkdownMath('from $5 to $10, or $5-$10')).toEqual({
      markdown: 'from \\$5 to \\$10, or \\$5-\\$10',
      hasMath: false,
    });
  });

  it('leaves code, URLs and escaped brackets as written', () => {
    const source = '`echo $HOME $PATH`\n```sh\ncost=$x$\n```\nhttps://a.example/?q=$b \\[1\\] \\$3';

    expect(prepareMarkdownMath(source)).toEqual({ markdown: source, hasMath: false });
  });

  it('reads bracket maths as dollar maths', () => {
    expect(prepareMarkdownMath('\\( x^2 \\) then\n\\[\ny = x\n\\]').markdown).toBe(
      '$x^2$ then\n$$\ny = x\n$$',
    );
  });
});

describe('display maths on one line', () => {
  it.each(['$$x^2$$', '\\[ x^2 \\]'])('puts the fences of %s on their own lines', (source) => {
    expect(prepareMarkdownMath(source).markdown).toBe('$$\nx^2\n$$');
  });

  it('keeps the list indent', () => {
    expect(prepareMarkdownMath('- a\n\n  $$x^2$$').markdown).toBe('- a\n\n  $$\n  x^2\n  $$');
  });

  it.each(['see $$x^2$$ here', '| $$x^2$$ |'])('leaves %s inline', (source) => {
    expect(prepareMarkdownMath(source).markdown).toBe(source);
  });

  it('stops drawing on a public page past the cap', () => {
    const many = '$a$ '.repeat(300);
    expect(preparePublicMath(many)).toEqual({ markdown: many, hasMath: false });
    expect(preparePublicMath('$a$').hasMath).toBe(true);
  });
});

describe('MarkdownRenderer maths', () => {
  it('draws inline and display maths instead of showing the dollars', async () => {
    const container = await drawn('Inline $E = mc^2$.\n\n$$\n\\frac{a}{b}\n$$');

    expect(container.querySelectorAll('.katex')).toHaveLength(2);
    expect(container.querySelector('.katex-display')).not.toBeNull();
    expect(container.textContent).not.toContain('$');
  });

  it('keeps a price next to maths as text', async () => {
    const container = await drawn('It costs $5 and $10, while $x^2$ is maths.');

    expect(container.querySelectorAll('.katex')).toHaveLength(1);
    expect(container.textContent).toContain('$5 and $10');
  });

  it('keeps a right-to-left sentence right-to-left around a formula', async () => {
    const container = await drawn('$x^2$ هذه معادلة');

    expect(container.querySelector('p')?.getAttribute('dir')).toBe('rtl');
  });

  it('gives model maths no way to add a link', async () => {
    const container = await drawn('$\\href{javascript:alert(1)}{x}$');

    expect(container.querySelector('a')).toBeNull();
  });
});
