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
  ALLOWED_TAGS = %w[a blockquote br code del em h1 h2 h3 h4 h5 h6 hr img li ol p pre strong ul].freeze
  ALLOWED_ATTRS = {
    "a" => %w[href title],
    "img" => %w[src alt title]
  }.freeze
  SAFE_SCHEMES = {
    "a" => %w[http https mailto],
    "img" => %w[http https]
  }.freeze
  UNSAFE_URL = /[\u0000-\u0020\u007f\\]/u
  SCHEME = /\A([a-z][a-z0-9+.-]*):/i

  module_function

  def safe_markdownify(input)
    text = input.to_s
    return "" if text.empty?

    html = Kramdown::Document.new(text, input: "GFM", hard_wrap: false).to_html
    fragment = Nokogiri::HTML.fragment(html)

    fragment.css("*").each do |node|
      unless ALLOWED_TAGS.include?(node.name)
        node.remove
        next
      end

      allowed = ALLOWED_ATTRS.fetch(node.name, [])
      node.attribute_nodes.each do |attr|
        name = attr.name.downcase
        if !allowed.include?(name) || (name == "href" || name == "src") && !safe_url?(node[name], node.name)
          node.remove_attribute(attr.name)
        end
      end
    end

    fragment.to_html
  end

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
end

Liquid::Template.register_filter(SafeMarkdownFilter)
