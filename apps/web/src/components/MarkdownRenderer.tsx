import ReactMarkdown from 'react-markdown';
import { Link } from 'react-router';

export default function MarkdownRenderer({ children }: { children: string }) {
  return (
    <ReactMarkdown
      skipHtml
      components={{
        a: ({ href, children: c }) => {
          const safe = href && /^(https?:|mailto:|tel:|\/)/i.test(href) ? href : undefined;
          if (safe && /^\/(?!\/)/.test(safe)) return <Link to={safe}>{c}</Link>;
          const external = safe?.startsWith('http');
          return (
            <a href={safe} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
              {c}
            </a>
          );
        },
        img: () => null,
      }}
    >
      {children}
    </ReactMarkdown>
  );
}
