require "cgi"
require "liquid"
require "kramdown"
require "nokogiri"

# Renders user-authored Markdown (e.g. catalog patternInfo/patternCaveats) as
# safe HTML. Callers must escape the input first so that raw HTML cannot be
# interpreted by kramdown:
#
#   {{ text | escape | safe_markdownify }}
#
# Kramdown does not filter unsafe URL schemes, so links and images are
# sanitized after conversion: only http/https/mailto links and http/https
# images (plus relative paths) are kept.
module SafeMarkdownFilter
  HEADING_TAGS = %w[h1 h2 h3 h4 h5 h6].freeze
  ALLOWED_TAGS = (
    %w[a blockquote br code del em hr img li ol p pre strong table tbody td th thead tr ul] +
    HEADING_TAGS
  ).freeze
  ALLOWED_ATTRS = {
    "a" => %w[href title],
    "img" => %w[src alt title]
  }.merge(HEADING_TAGS.to_h { |tag| [tag, %w[id]] }).freeze
  SAFE_SCHEMES = {
    "a" => %w[http https mailto],
    "img" => %w[http https]
  }.freeze
  UNSAFE_URL = /[\u0000-\u0020\u007f\\]/u
  SCHEME = /\A([a-z][a-z0-9+.-]*):/i

  # Keep this a public instance method so Liquid can register the filter.
  def safe_markdownify(input)
    text = input.to_s
    return "" if text.empty?

    # Disable Rouge highlighting: its wrapper div and span markup are not
    # allowlisted, so language-tagged fences would lose their code text.
    html = Kramdown::Document.new(text, input: "GFM", hard_wrap: false,
                                        syntax_highlighter: nil).to_html
    fragment = Nokogiri::HTML.fragment(html)

    fragment.css("*").each do |node|
      unless ALLOWED_TAGS.include?(node.name)
        node.remove
        next
      end

      allowed = ALLOWED_ATTRS.fetch(node.name, [])
      node.attribute_nodes.each do |attr|
        name = attr.name.downcase
        if !allowed.include?(name) ||
           (name == "href" || name == "src") && !safe_url?(node[name], node.name)
          node.remove_attribute(attr.name)
        end
      end
    end

    # The `escape` filter encodes text before kramdown parses it, so code text
    # carries a second layer of entities (e.g. `&quot;` -> `&amp;quot;`).
    # Unescape once in code text nodes only; Nokogiri re-escapes on output,
    # so raw authored HTML still cannot be injected.
    fragment.css("code").each do |node|
      node.children.each do |child|
        child.content = CGI.unescapeHTML(child.content) if child.text?
      end
    end

    fragment.to_html
  end

  private

  def safe_url?(value, tag)
    url = value.to_s.strip
    return true if url.empty?
    return false if url.match?(UNSAFE_URL)
    return false if url.start_with?("//")

    match = SCHEME.match(url)
    if match
      SAFE_SCHEMES.fetch(tag, []).include?(match[1].downcase)
    else
      true
    end
  end

  extend self
end

Liquid::Template.register_filter(SafeMarkdownFilter)
