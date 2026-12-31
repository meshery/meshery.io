# Picks the designs that a catalog design page shows under "Related Designs".
# This runs once per build, so that the pages do not have to compare every
# design with every other one in Liquid.
#
# Two designs are related when they use the same model or have the same
# category. The best matches come first:
#
# 1. Shared models. A rare model counts more than a common one, because most
#    designs use "kubernetes".
# 2. The same category.
# 3. The designs that follow the current one in the catalog. Many designs only
#    share "kubernetes", and this gives each of their pages other suggestions.
module RelatedDesigns
  LIMIT = 3
  # The catalog does not list these designs, so no page should suggest them.
  # Same rule as _includes/catalog-design-eligibility.html;
  # test/related-designs.test.cjs checks that the two match.
  HIDDEN_NAME_FRAGMENTS = ["untitled design", "e2e test", "publishing test"].freeze

  # Other names for the same model. Same rule as
  # _includes/partials/compatibility-model.html, and the test checks this too.
  MODEL_ALIASES = {
    "istio" => "istio-base",
    "istio-rate-limit-operator" => "istio-ratelimit-operator"
  }.freeze

  Design = Struct.new(:document, :index, :name, :category, :models)

  module_function

  # Like Liquid's slugify filter, so "Azure Kubernetes Service" and
  # "azure-kubernetes-service" are the same model.
  def model_slug(name)
    slug = name.downcase.gsub(/[^\p{M}\p{L}\p{Nd}]+/, "-").gsub(/\A-|-\z/, "")
    MODEL_ALIASES.fetch(slug, slug)
  end

  def design(document, index)
    data = document.data
    name = data["name"].to_s.downcase.split.join(" ")
    category = data["type"].to_s.strip.downcase
    models = Array(data["compatibility"]).grep(String).map { |model| model_slug(model) }
    Design.new(document, index, name, category, models.reject(&:empty?).uniq)
  end

  def listed?(design)
    data = design.document.data
    !data["patternId"].to_s.empty? &&
      data["Status"] != "ComingSoon" &&
      HIDDEN_NAME_FRAGMENTS.none? { |fragment| design.name.include?(fragment) }
  end

  def model_weights(designs)
    designs.flat_map(&:models).tally.transform_values { |count| Math.log(1 + designs.size.fdiv(count)) }
  end

  def pick(current, candidates, weights, total)
    ranked = candidates.filter_map do |other|
      # Some designs are published more than once under the same name.
      next if other.name == current.name

      score = (current.models & other.models).sum { |model| weights[model] }
      same_category = !current.category.empty? && other.category == current.category
      next unless score.positive? || same_category

      [[-score, same_category ? 0 : 1, (other.index - current.index) % total], other]
    end
    ranked.sort_by(&:first).map(&:last).uniq(&:name).first(LIMIT)
  end

  # Only the fields that _includes/partials/mini-card.html shows. Documents that
  # refer to each other could not be converted to JSON.
  def card(design)
    design.document.data.slice("name", "type", "patternId").merge("url" => design.document.url)
  end

  def apply(documents)
    designs = documents.each_with_index.map { |document, index| design(document, index) }
    candidates = designs.select { |design| listed?(design) }
    weights = model_weights(candidates)
    designs.each do |design|
      related = pick(design, candidates, weights, designs.size)
      design.document.data["related_designs"] = related.map { |other| card(other) }
    end
  end
end

if defined?(Jekyll::Hooks)
  Jekyll::Hooks.register :site, :post_read do |site|
    RelatedDesigns.apply(site.collections["catalog"]&.docs || [])
  end
end
