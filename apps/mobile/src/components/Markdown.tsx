import { Fragment, type ReactNode } from 'react';
import { Linking, View } from 'react-native';
import { colors, font, space } from '@/theme';
import { Txt } from './ui';

// A small Markdown renderer for legal documents and support text: headings, paragraphs, bullet
// and numbered lists, **bold**, *italic* and [links](https://…). Admins write these documents in
// the console; nothing here runs HTML.

type Block = { kind: 'h1' | 'h2' | 'h3' | 'p' | 'li' | 'ol' | 'hr'; text: string; n?: number };

function parse(md: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: 'p', text: para.join(' ') });
    para = [];
  };
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) {
      flush();
      out.push({ kind: (['h1', 'h2', 'h3'] as const)[m[1]!.length - 1]!, text: m[2]! });
    } else if (/^(-{3,}|\*{3,})$/.test(line)) {
      flush();
      out.push({ kind: 'hr', text: '' });
    } else if ((m = line.match(/^[-*+]\s+(.*)$/))) {
      flush();
      out.push({ kind: 'li', text: m[1]! });
    } else if ((m = line.match(/^(\d+)[.)]\s+(.*)$/))) {
      flush();
      out.push({ kind: 'ol', text: m[2]!, n: Number(m[1]) });
    } else {
      para.push(line);
    }
  }
  flush();
  return out;
}

/** **bold**, *italic* and [text](url) inside a line. */
function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('**')) {
      parts.push(
        <Txt key={i++} style={{ fontFamily: font.semibold, color: colors.text }}>
          {tok.slice(2, -2)}
        </Txt>,
      );
    } else if (tok.startsWith('[')) {
      const [, label, url] = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/)!;
      parts.push(
        <Txt key={i++} color={colors.accent} onPress={() => /^(https?:|mailto:|tel:)/.test(url!) && void Linking.openURL(url!)}>
          {label}
        </Txt>,
      );
    } else {
      parts.push(
        <Txt key={i++} style={{ fontStyle: 'italic' }}>
          {tok.slice(1, -1)}
        </Txt>,
      );
    }
    last = m.index! + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function Markdown({ children }: { children: string }) {
  const body = { fontSize: 14, lineHeight: 21, color: colors.textDim };
  return (
    <View style={{ gap: space.md }}>
      {parse(children).map((b, i) => {
        switch (b.kind) {
          case 'h1':
            return (
              <Txt key={i} style={{ fontFamily: font.bold, fontSize: 20, color: colors.text, letterSpacing: -0.4, marginTop: i ? space.sm : 0 }}>
                {inline(b.text)}
              </Txt>
            );
          case 'h2':
            return (
              <Txt key={i} style={{ fontFamily: font.semibold, fontSize: 16, color: colors.text, marginTop: space.sm }}>
                {inline(b.text)}
              </Txt>
            );
          case 'h3':
            return (
              <Txt key={i} style={{ fontFamily: font.semibold, fontSize: 14.5, color: colors.text }}>
                {inline(b.text)}
              </Txt>
            );
          case 'hr':
            return <View key={i} style={{ height: 1, backgroundColor: colors.border, marginVertical: space.xs }} />;
          case 'li':
          case 'ol':
            return (
              <View key={i} style={{ flexDirection: 'row', gap: space.sm, paddingLeft: 4 }}>
                <Txt style={[body, { minWidth: 14 }]}>{b.kind === 'ol' ? `${b.n}.` : '•'}</Txt>
                <Txt style={[body, { flex: 1 }]}>{inline(b.text)}</Txt>
              </View>
            );
          default:
            return (
              <Fragment key={i}>
                <Txt style={body}>{inline(b.text)}</Txt>
              </Fragment>
            );
        }
      })}
    </View>
  );
}
