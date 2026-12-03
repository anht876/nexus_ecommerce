import { describe, expect, it } from 'vitest';
import {
  htmlToText,
  renderTemplate,
  TemplateRenderError,
} from './template-renderer.js';

const BODY = '<h1>{{title}}</h1><p>{{content}}</p>';

describe('renderTemplate', () => {
  it('renders subject and body with all required vars present', () => {
    const rendered = renderTemplate({
      subjectTemplate: '[Nexus] {{title}}',
      bodyTemplate: BODY,
      requiredVars: ['title', 'content'],
      vars: { title: 'Outbid', content: 'Your bid was exceeded' },
    });
    expect(rendered.subject).toBe('[Nexus] Outbid');
    expect(rendered.html).toContain('<h1>Outbid</h1>');
    expect(rendered.html).toContain('<p>Your bid was exceeded</p>');
    expect(rendered.text).toContain('Outbid');
    expect(rendered.text).not.toContain('<h1>');
  });

  it('HTML-escapes variables (XSS defense)', () => {
    const rendered = renderTemplate({
      subjectTemplate: '{{title}}',
      bodyTemplate: '<p>{{content}}</p>',
      requiredVars: ['content'],
      vars: {
        title: '<b>x</b>',
        content: '<script>alert("xss")</script>',
      },
    });
    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).toContain('&lt;script&gt;');
    expect(rendered.subject).not.toContain('<b>');
  });

  it('rejects templates using unescaped {{{raw}}} or {{&raw}} syntax', () => {
    for (const body of ['<p>{{{content}}}</p>', '<p>{{&content}}</p>']) {
      expect(() =>
        renderTemplate({
          subjectTemplate: '{{title}}',
          bodyTemplate: body,
          requiredVars: ['content'],
          vars: { title: 't', content: 'c' },
        }),
      ).toThrowError(
        expect.objectContaining({ code: 'TEMPLATE_RENDER_FAILED' }),
      );
    }
  });

  it('fails with TEMPLATE_VARS_MISSING and lists every missing var', () => {
    try {
      renderTemplate({
        subjectTemplate: '{{title}}',
        bodyTemplate: '<p>{{content}}</p><p>{{orderId}}</p>',
        requiredVars: ['content', 'orderId'],
        vars: { title: 't', content: '   ' },
      });
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(TemplateRenderError);
      const renderError = error as TemplateRenderError;
      expect(renderError.code).toBe('TEMPLATE_VARS_MISSING');
      expect(renderError.missingVars).toEqual(['content', 'orderId']);
    }
  });

  it('treats null and whitespace-only values as missing', () => {
    expect(() =>
      renderTemplate({
        subjectTemplate: '{{title}}',
        bodyTemplate: BODY,
        requiredVars: ['content'],
        vars: { title: 't', content: null },
      }),
    ).toThrowError(expect.objectContaining({ code: 'TEMPLATE_VARS_MISSING' }));
  });

  it('passes optional vars that are absent (only required ones are checked)', () => {
    const rendered = renderTemplate({
      subjectTemplate: '{{title}}',
      bodyTemplate: '<p>{{content}}</p>{{#if note}}<p>{{note}}</p>{{/if}}',
      requiredVars: ['content'],
      vars: { title: 't', content: 'c' },
    });
    expect(rendered.html).not.toContain('note');
  });

  it('fails permanently on a malformed template', () => {
    expect(() =>
      renderTemplate({
        subjectTemplate: '{{title',
        bodyTemplate: BODY,
        requiredVars: [],
        vars: {},
      }),
    ).toThrowError(expect.objectContaining({ code: 'TEMPLATE_RENDER_FAILED' }));
  });
});

describe('htmlToText', () => {
  it('strips tags, decodes escaped entities and keeps line structure', () => {
    const text = htmlToText(
      '<html><body><h1>Hi &amp; bye</h1><p>Line</p><script>evil()</script><br>More</body></html>',
    );
    expect(text).toContain('Hi & bye');
    expect(text).not.toContain('evil()');
    expect(text).not.toContain('<');
    expect(text).toContain('More');
  });
});
