const postStatus = document.querySelector("#postStatus");
const postTitle = document.querySelector("#postTitle");
const postDate = document.querySelector("#postDate");
const postContent = document.querySelector("#postContent");

const params = new URLSearchParams(window.location.search);
const requestedSlug = params.get("post");

loadPost();

async function loadPost() {
  if (!requestedSlug) {
    showError("No post was selected.", "Post not found");
    return;
  }

  try {
    const postsResponse = await fetch("posts.json", { cache: "no-cache" });

    if (!postsResponse.ok) {
      throw new Error("Could not load posts.json (" + postsResponse.status + ")");
    }

    const posts = await postsResponse.json();
    if (!Array.isArray(posts)) {
      throw new Error("posts.json must contain an array");
    }

    const post = posts.find((item) => item.slug === requestedSlug);

    if (!post) {
      showError("This post does not exist in posts.json.", "Post not found");
      return;
    }

    const texResponse = await fetch(post.file, { cache: "no-cache" });

    if (!texResponse.ok) {
      throw new Error("Could not load " + post.file + " (" + texResponse.status + ")");
    }

    const tex = await texResponse.text();
    const parsedPost = parseLatexPost(tex, texResponse.url || new URL(post.file, window.location.href).href);

    document.title = post.title || parsedPost.title || "Blog Post";
    postTitle.textContent = post.title || parsedPost.title || "Untitled Post";
    postDate.textContent = post.date || parsedPost.date || "";
    postContent.innerHTML = parsedPost.html;
    postStatus.textContent = "";
  } catch (error) {
    console.error("Could not load blog post:", error);
    showError("Could not load this post. Check the connection and the post file, then try refreshing.");
    return;
  }

  // The article is already visible; a delayed or unavailable math library
  // must never be reported as a missing post.
  await typesetPost();
}

async function typesetPost() {
  try {
    // The HTML creates this promise before its deferred MathJax script.
    // DOMContentLoaded waits for that script to load or fail.
    if (window.mathJaxScriptReady) await window.mathJaxScriptReady;

    const mathJax = window.MathJax;
    if (mathJax?.startup?.promise) await mathJax.startup.promise;

    if (typeof mathJax?.typesetPromise !== "function") {
      throw new Error("MathJax is unavailable");
    }
    await mathJax.typesetPromise([postContent]);
  } catch (error) {
    console.warn("Could not render equations:", error);
    postStatus.textContent = "The post is loaded, but its equations could not be rendered. Try refreshing.";
  }
}

function showError(message, title = "Could not load post") {
  postTitle.textContent = title;
  postDate.textContent = "";
  postContent.innerHTML = "";
  postStatus.textContent = message;
}

function parseLatexPost(tex, texUrl) {
  const title = readLatexCommand(tex, "title");
  const date = readLatexCommand(tex, "date");
  let body = getDocumentBody(tex);

  body = stripLatexComments(body);
  body = body
    .replace(/\\maketitle/g, "")
    .replace(/\\tableofcontents/g, "")
    .replace(/\\newpage/g, "")
    .trim();

  const protectedMath = protectMathBlocks(body);
  const protectedImages = protectImageBlocks(protectedMath.text, protectedMath.math, texUrl);
  const html = restoreImageBlocks(
    latexTextToHtml(protectedImages.text, protectedMath.math), protectedImages
  );

  return { title, date, html };
}

function readLatexCommand(tex, command) {
  const match = tex.match(new RegExp(`\\\\${command}\\{([^}]*)\\}`));
  return match ? match[1].trim() : "";
}

function getDocumentBody(tex) {
  const match = tex.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/);
  return match ? match[1] : tex;
}

function stripLatexComments(tex) {
  return tex
    .split("\n")
    .map((line) => line.replace(/(^|[^\\])%.*/, "$1").trimEnd())
    .join("\n");
}

function protectMathBlocks(text) {
  const math = [];
  const patterns = [
    /\\begin\{(?:equation|equation\*|align|align\*|gather|gather\*|multline|multline\*)\}[\s\S]*?\\end\{(?:equation|equation\*|align|align\*|gather|gather\*|multline|multline\*)\}/g,
    /\\\[[\s\S]*?\\\]/g,
    /\$\$[\s\S]*?\$\$/g,
    /\\\([\s\S]*?\\\)/g,
  ];

  let protectedText = text;

  patterns.forEach((pattern) => {
    protectedText = protectedText.replace(pattern, (match) => {
      const token = `@@MATH_${math.length}@@`;
      math.push(match);
      return token;
    });
  });

  return { text: protectedText, math };
}

// Protect figures before paragraph splitting so blank lines inside them do not
// break the figure, and keep generated HTML out of the LaTeX text escaping pass.
function protectImageBlocks(text, math, texUrl) {
  const figures = [];
  const images = [];
  const graphicsPattern = /\\includegraphics\*?\s*(?:\[([^\]]*)\]\s*)?\{([^{}]+)\}/g;

  let protectedText = text.replace(
    /\\begin\{(figure\*?)\}(?:\s*\[[^\]]*\])?([\s\S]*?)\\end\{\1\}/g,
    (match, environment, body) => {
      const graphics = [...body.matchAll(graphicsPattern)];
      if (!graphics.length) return match;

      const caption = readFigureCaption(body);
      const number = figures.filter((figure) => figure.hasCaption).length + 1;
      const captionHtml = caption === null
        ? ""
        : '<figcaption>Figure ' + number + ': ' + inlineLatexToHtml(caption, math) + '</figcaption>';
      const imageHtml = graphics.map((graphic) => graphicToHtml(graphic[1], graphic[2], texUrl)).join("\n");
      const index = figures.length;
      figures.push({
        html: '<figure class="latex-figure">' + imageHtml + captionHtml + '</figure>',
        hasCaption: caption !== null
      });
      return "\n\n@@FIGURE_" + index + "@@\n\n";
    }
  );

  protectedText = protectedText.replace(graphicsPattern, (match, options, path) => {
    const index = images.length;
    images.push(graphicToHtml(options, path, texUrl));
    return "@@IMAGE_" + index + "@@";
  });

  return { text: protectedText, figures, images };
}

function restoreImageBlocks(html, protectedImages) {
  return html.replace(/@@(FIGURE|IMAGE)_(\d+)@@/g, (match, kind, index) => {
    const entry = kind === "FIGURE" ? protectedImages.figures[Number(index)]?.html
      : protectedImages.images[Number(index)];
    return entry ?? match;
  });
}

function readFigureCaption(body) {
  const match = /\\caption\*?\s*(?:\[[^\]]*\]\s*)?\{/.exec(body);
  if (!match) return null;

  const start = match.index + match[0].length;
  let depth = 1;
  for (let i = start; i < body.length; i++) {
    if (body[i] === "\\") {
      i++;
      continue;
    }
    if (body[i] === "{") depth++;
    if (body[i] === "}" && --depth === 0) return body.slice(start, i).trim();
  }
  return null;
}

function graphicToHtml(options, rawPath, texUrl) {
  const path = rawPath.trim();
  const name = path.split("/").pop() || "Image";
  let url;
  try {
    url = new URL(path, texUrl);
    if (!["http:", "https:"].includes(url.protocol)) throw new Error("Unsupported image URL");
  } catch {
    return '<span class="latex-image-error">' + escapeHtml("Invalid image path: " + path) + '</span>';
  }

  const width = graphicWidth(options || "");
  const style = width ? ' style="width:' + escapeHtml(width) + '"' : "";
  return '<img class="latex-image" src="' + escapeHtml(url.href) +
    '" alt="' + escapeHtml(name) + '" loading="lazy" decoding="async"' + style + '>';
}

function graphicWidth(options) {
  const match = /(?:^|,)\s*width\s*=\s*(\{[^{}]*\}|[^,]+)/.exec(options);
  if (!match) return "";
  const value = match[1].trim().replace(/^\{|\}$/g, "").trim();
  const relative = /^(\d+(?:\.\d+)?|\.\d+)?\s*\\(?:textwidth|linewidth|columnwidth)$/.exec(value);
  if (relative) {
    const percent = Number(relative[1] || 1) * 100;
    return Number.isFinite(percent) && percent > 0 ? Math.min(percent, 100) + "%" : "";
  }
  const absolute = /^(\d+(?:\.\d+)?|\.\d+)\s*(px|pt|cm|mm|in|em|rem|\\?%)$/.exec(value);
  if (!absolute) return "";
  const size = Number(absolute[1]);
  return Number.isFinite(size) && size > 0 ? size + absolute[2].replace("\\", "") : "";
}

function latexTextToHtml(text, math) {
  const blocks = text
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);

  return blocks.map((block) => latexBlockToHtml(block, math)).join("\n");
}

function latexBlockToHtml(block, math) {
  if (/^@@FIGURE_\d+@@$/.test(block)) return block;

  if (block.startsWith("\\section")) {
    return headingHtml(block, "section", "h2", math);
  }

  if (block.startsWith("\\subsection")) {
    return headingHtml(block, "subsection", "h3", math);
  }

  if (block.startsWith("\\subsubsection")) {
    return headingHtml(block, "subsubsection", "h4", math);
  }

  if (block.startsWith("\\begin{itemize}")) {
    return listHtml(block, "itemize", "ul", math);
  }

  if (block.startsWith("\\begin{enumerate}")) {
    return listHtml(block, "enumerate", "ol", math);
  }

  if (block.startsWith("\\begin{quote}")) {
    return quoteHtml(block, math);
  }

  if (block.startsWith("@@MATH_") && block.endsWith("@@")) {
    return `<div class="math-block">${restoreMath(block, math)}</div>`;
  }

  return `<p>${inlineLatexToHtml(block, math)}</p>`;
}

function headingHtml(block, command, tag, math) {
  const content = readBlockArgument(block, command);
  return `<${tag}>${inlineLatexToHtml(content, math)}</${tag}>`;
}

function listHtml(block, environment, tag, math) {
  const content = block
    .replace(new RegExp(`^\\\\begin\\{${environment}\\}`), "")
    .replace(new RegExp(`\\\\end\\{${environment}\\}$`), "")
    .trim();

  const items = content
    .split(/\\item/g)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => `<li>${inlineLatexToHtml(item, math)}</li>`)
    .join("");

  return `<${tag}>${items}</${tag}>`;
}

function quoteHtml(block, math) {
  const content = block
    .replace(/^\\begin\{quote\}/, "")
    .replace(/\\end\{quote\}$/, "")
    .trim();

  return `<blockquote>${inlineLatexToHtml(content, math)}</blockquote>`;
}

function readBlockArgument(block, command) {
  const match = block.match(new RegExp(`^\\\\${command}\\*?\\{([\\s\\S]*)\\}$`));
  return match ? match[1].trim() : block;
}

function inlineLatexToHtml(text, math) {
  let html = escapeHtml(text)
    .replace(/\\LaTeX\{\}/g, "LaTeX")
    .replace(/\\TeX\{\}/g, "TeX")
    .replace(/\\textbf\{([^{}]*)\}/g, "<strong>$1</strong>")
    .replace(/\\emph\{([^{}]*)\}/g, "<em>$1</em>")
    .replace(/\\textit\{([^{}]*)\}/g, "<em>$1</em>")
    .replace(/\\href\{([^{}]*)\}\{([^{}]*)\}/g, '<a href="$1">$2</a>')
    .replace(/\\url\{([^{}]*)\}/g, '<a href="$1">$1</a>')
    .replace(/``/g, "&ldquo;")
    .replace(/''/g, "&rdquo;")
    .replace(/---/g, "&mdash;")
    .replace(/--/g, "&ndash;")
    .replace(/\\ /g, " ")
    .replace(/\\\\/g, "<br>");

  html = html.replace(/@@MATH_(\d+)@@/g, (match, index) => restoreMathByIndex(Number(index), math));

  return html;
}

function restoreMath(token, math) {
  return token.replace(/@@MATH_(\d+)@@/g, (match, index) => restoreMathByIndex(Number(index), math));
}

function restoreMathByIndex(index, math) {
  return escapeHtml(math[index] || "");
}

function escapeHtml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
