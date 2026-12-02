import { interpolateTemplate } from './interpolate-template';

describe('interpolateTemplate', () => {
  const vars = { streamTitle: 'Plain title', streamerName: 'Xelar' };

  it('replaces placeholders inside nested strings', () => {
    const payload = {
      content: '${streamerName} is live',
      embeds: [
        {
          title: '${streamTitle}',
          fields: [{ name: 'By', value: '${streamerName}' }],
        },
      ],
    };

    const result = interpolateTemplate(payload, vars);

    expect(result).toEqual({
      content: 'Xelar is live',
      embeds: [
        { title: 'Plain title', fields: [{ name: 'By', value: 'Xelar' }] },
      ],
    });
  });

  // Stream titles are free text; a substituted value must always stay plain string content.
  it.each([
    ['double quotes', 'He said "hi"'],
    ['a backslash', 'C:\\games\\run'],
    ['a newline', 'line one\nline two'],
    ['a trailing backslash', 'ends with \\'],
    ['quotes, commas and braces', 'a "b", c: {d}'],
  ])('keeps a value with %s intact', (_, title) => {
    const result = interpolateTemplate(
      { embeds: [{ title: '${streamTitle}' }] },
      { streamTitle: title },
    );

    expect(result).toEqual({ embeds: [{ title }] });
  });

  it('does not treat `$` patterns in a value as replacement tokens', () => {
    const result = interpolateTemplate(
      { content: '${streamTitle}' },
      { streamTitle: "costs $& and $' and $1" },
    );

    expect(result).toEqual({ content: "costs $& and $' and $1" });
  });

  it('does not expand placeholders that appear inside a substituted value', () => {
    const result = interpolateTemplate(
      { content: '${streamTitle}' },
      { ...vars, streamTitle: '${streamerName}' },
    );

    expect(result).toEqual({ content: '${streamerName}' });
  });

  it('leaves unknown placeholders as-is', () => {
    expect(interpolateTemplate({ content: 'hi ${unknownVar}' }, vars)).toEqual({
      content: 'hi ${unknownVar}',
    });
  });

  it('keeps non-string values and object keys unchanged', () => {
    const payload = {
      color: 0x5865f2,
      inline: true,
      missing: null,
      '${streamerName}': 'k',
    };

    expect(interpolateTemplate(payload, vars)).toEqual(payload);
  });

  it('returns null / undefined as-is', () => {
    expect(interpolateTemplate(null, vars)).toBeNull();
    expect(interpolateTemplate(undefined, vars)).toBeUndefined();
  });

  it('does not mutate the input', () => {
    const payload = { embeds: [{ title: '${streamTitle}' }] };

    interpolateTemplate(payload, vars);

    expect(payload).toEqual({ embeds: [{ title: '${streamTitle}' }] });
  });
});
