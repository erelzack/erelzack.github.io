const blogStatus = document.querySelector("#blogStatus");
const blogList = document.querySelector("#blogList");
const projectStatus = document.querySelector("#projectStatus");
const projectList = document.querySelector("#projectList");

async function loadEntries(path, list, status, render, emptyText, errorText) {
  try {
    const response = await fetch(path, { cache: "no-cache" });
    if (!response.ok) throw new Error("Could not load " + path);
    const entries = await response.json();
    if (!Array.isArray(entries)) throw new Error("Expected a JSON array");

    list.replaceChildren();
    entries.forEach((entry) => {
      if (entry && typeof entry.title === "string") list.appendChild(render(entry));
    });
    status.textContent = list.children.length ? "" : emptyText;
    status.hidden = Boolean(list.children.length);
  } catch (error) {
    console.error(error);
    status.textContent = errorText;
    status.hidden = false;
  }
}

function safeLink(value, fallback) {
  if (typeof value === "string" && value.trim()) {
    try {
      const url = new URL(value, window.location.href);
      if (url.protocol === "https:" || url.protocol === "http:") return url.href;
    } catch (error) {
      // Use the default URL or an unlinked project.
    }
  }
  return fallback;
}

function renderBlogPost(post) {
  const card = document.createElement("a");
  const title = document.createElement("h3");
  const date = document.createElement("p");
  const description = document.createElement("p");

  card.className = "blog-post";
  card.href = safeLink(post.url, "blog/post.html?post=" + encodeURIComponent(post.slug || ""));
  title.textContent = post.title;
  date.className = "blog-meta";
  date.textContent = post.date || "";
  description.textContent = post.description || "";

  card.append(title);
  if (post.date) card.append(date);
  if (post.description) card.append(description);
  return card;
}

function renderProject(project) {
  const card = document.createElement("article");
  const title = document.createElement("h3");
  const description = document.createElement("p");
  const url = safeLink(project.url, "");

  card.className = "project-card";
  if (url) {
    const link = document.createElement("a");
    link.href = url;
    link.textContent = project.title;
    title.appendChild(link);
  } else {
    title.textContent = project.title;
  }
  description.textContent = project.description || "";
  card.append(title);
  if (project.description) card.append(description);
  return card;
}

loadEntries("blog/posts.json", blogList, blogStatus, renderBlogPost,
  "No blog posts published yet.", "Could not load blog posts. Please try again later.");
loadEntries("projects.json", projectList, projectStatus, renderProject,
  "No projects published yet.", "Could not load projects. Please try again later.");
