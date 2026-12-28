require "cgi"

# Populates Jekyll SEO title and description metadata on extension pages from
# their frontmatter.
#
# - title: the extension's display name (for example "Helm Plugin for Kanvas
#   Snapshot"), instead of the title Jekyll derives from the file name ("Helm
#   Kanvas Snapshot").
# - description: when the page has none, the first paragraph of extensionInfo,
#   shortened to fit a search-result snippet. It is used for metadata only; the
#   layout already shows the full text.
module ExtensionPageMetadata
  MAX_DESCRIPTION_LENGTH = 160

  module_function

  def clean(value)
    value.to_s.scrub.gsub(/\s+/, " ").strip
  end

  # Shorten at a word boundary and mark the cut with an ellipsis.
  def truncate(text, max = MAX_DESCRIPTION_LENGTH)
    return text if text.length <= max

    cut = text[0, max - 1]
    cut = cut[0, cut.rindex(" ")] if cut.rindex(" ")
    "#{cut.sub(/[\s,;:.]+\z/, "")}…"
  end

  def build_description(info)
    return nil unless info.is_a?(String)

    paragraph = info.scrub.strip.split(/\n\s*\n/).first
    description = clean(CGI.unescapeHTML(paragraph.to_s))
    description.empty? ? nil : truncate(description)
  end

  def apply(document)
    return unless document.collection&.label == "extensions"

    name = clean(document.data["name"])
    document.data["title"] = name unless name.empty?

    return unless clean(document.data["description"]).empty?

    description = build_description(document.data["extensionInfo"])
    return unless description

    document.data["description"] = description
    # _layouts/page.html prints page.description above the content. This one is
    # generated for metadata only, so keep it out of the page body.
    document.data["hide_description"] = true unless document.data.key?("hide_description")
  end
end

if defined?(Jekyll::Hooks)
  # Run once after the site is read, before any page renders, so every reader
  # of the extension data sees the same title and description.
  Jekyll::Hooks.register :site, :post_read do |site|
    site.collections["extensions"]&.docs&.each { |doc| ExtensionPageMetadata.apply(doc) }
  end
end
