"use client";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export default function Markdown({ children }: { children: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
          // 바깥 이미지는 화면에 뜨는 것만으로 그 주소에 요청이 나가, 첨부에 숨긴 지시로 대화 내용을 빼낼 수 있다 → 눌러야 열리는 링크로
          img: ({ src, alt }) => {
            const url = typeof src === "string" ? src : "";
            if (/^\/(?![\/\\])/.test(url)) return <img src={url} alt={alt ?? ""} />;
            return url ? <a href={url} target="_blank" rel="noreferrer">이미지 열기{alt ? `: ${alt}` : ""}</a> : null;
          },
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
