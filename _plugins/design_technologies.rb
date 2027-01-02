require "date"
require "json"
require "yaml"

# Lists the technologies of each catalog design, for the catalog filter, the
# search and the "Models" field on the design page.
#
# The "compatibility" list comes from Meshery Cloud and often leaves out models
# that the design is built from. The design file names the model of every
# component, so this adds the missing ones after the existing entries. It runs
# once per build and does not change any file.
module DesignTechnologies
  # Meshery's own shapes and icons for drawing. These are not technologies.
  DRAWING_MODELS = %w[
    meshery-arrows
    meshery-core
    meshery-dev-icons
    meshery-flowchart
    meshery-shapes
    meshery-simple-line-icons
  ].freeze

  module_function

  # The design files end in .yml, but Meshery Cloud writes them as JSON.
  # Reading them as YAML would take much longer.
  def parse(text)
    JSON.parse(text)
  rescue JSON::ParserError
    YAML.safe_load(text, permitted_classes: [Date, Time], aliases: true)
  end

  # Some names stand for the same model, such as "Istio" and "istio-base". Use the
  # name of the model page for all of them, so that the filter has one entry.
  def page_name(name)
    RelatedDesigns::MODEL_ALIASES.fetch(Jekyll::Utils.slugify(name.to_s), name)
  end

  # Newer design files name the model in "modelReference", older ones in "model".
  # The name is not always a slug, but the model pages and the filter use slugs.
  def model_name(component)
    return unless component.is_a?(Hash)

    models = component.values_at("modelReference", "model").grep(Hash)
    models.map { |model| page_name(Jekyll::Utils.slugify(model["name"].to_s)) }.find { |name| !name.empty? }
  end

  # The models of the components, the most used ones first.
  def models(design)
    components = design.is_a?(Hash) ? design["components"] : nil
    counts = Array(components).filter_map { |component| model_name(component) }.tally
    counts.sort_by { |name, count| [-count, name] }.map(&:first)
  end

  # A design file that is missing or broken must not stop the build. The design
  # then keeps the technologies from its "compatibility" list.
  def models_in_file(site, document)
    id, version = document.data.values_at("patternId", "publishedVersion").map(&:to_s)
    path = site.in_source_dir("catalog", id, version, "design.yml")
    models(parse(File.read(path, encoding: "UTF-8")))
  rescue SystemCallError, Psych::Exception, ArgumentError => e
    Jekyll.logger.warn("Design Technologies:", "#{document.relative_path}: #{e.message}")
    []
  end

  def apply(site)
    docs = ->(label) { site.collections[label]&.docs || [] }
    # Only models that have a page on this site, so that every name can be a link.
    known = (docs["models"] + docs["custom-models"]).map { |model| model.data["slug"] } - DRAWING_MODELS

    docs["catalog"].each do |document|
      listed = Array(document.data["compatibility"]).map { |name| page_name(name) }
      names = listed + (models_in_file(site, document) & known)
      document.data["technologies"] = names.uniq { |name| Jekyll::Utils.slugify(name.to_s) }
    end
  end
end

if defined?(Jekyll::Hooks)
  Jekyll::Hooks.register :site, :post_read do |site|
    DesignTechnologies.apply(site)
  end
end
