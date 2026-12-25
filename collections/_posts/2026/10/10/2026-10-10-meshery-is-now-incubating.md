---
title: "Meshery is now a CNCF Incubating Project"
subheading: "Meshery has officially been accepted as a CNCF Incubating project! <br> Read about our growth and join us at KubeCon + CloudNativeCon North America 2026."
date: 2026-10-10
author: Sangram Rath
featured-image: /assets/images/posts/2026/10/meshery-incubation-announcement.webp
categories:
  - announcements
  - cncf
  - kubecon
  - cloudnativecon
  - open-source
---

It is official: the **Cloud Native Computing Foundation (CNCF) Technical Oversight Committee has voted to accept Meshery as an Incubating project**! This marks a massive milestone in our journey from a Sandbox project to becoming the premier cloud native manager and infrastructure management platform.

## Project Pulse

Meshery has evolved far beyond its initial iterations. Today, it stands as an expansive cloud native manager designed to simplify the complex lifecycle of modern infrastructure. Instead of leaving you to wrestle with an endless pile of YAML, Meshery allows you to treat your cluster as a dynamic knowledge graph. This approach provides multi-cluster fleet management, deep visibility, and an extensible architecture that brings order and automation to cloud native operations.

## A Community-Driven Triumph

This incubation milestone belongs to the community. It is a direct result of the relentless collaboration and innovation from developers around the globe. Since entering the CNCF Sandbox on June 22, 2021, our ecosystem’s growth has been staggering:

* **5th highest-velocity project** in the CNCF.
* **350% increase in code commits** between July 1, 2025 to July 1, 2026.
* **7,000+ Contributors** helping build and refine the platform.
* **1,000+ Contributing Organizations** backing the ecosystem.
* **36.6% Year-Over-Year Increase** in active community contributors.
* **15,000 GitHub stars**

These metrics are more than just numbers, they reflect the real-world trust and reliance that users and organizations are placing in Meshery to design, operate, and manage their cloud native deployments at scale.

## The Future

In the era of AI, Meshery is working on tackling critical gaps in cloud-native AI by grounding LLMs in rich, topology-aware context rather than leaving them to hallucinate over raw, isolated YAML manifests. By exposing cloud-native infrastructures as an active semantic knowledge graph, Meshery provides agents with full structural visibility into relationships, dependencies, and policy guardrails before they generate or mutate configurations. Subsequently, visualizing these AI-generated changes for review ensures a human remains in the loop. Crucially, these improvements to Meshery treats AI agents as first-class operators. We are also refining `mesheryctl` for headless, non-interactive execution and rolling out token-efficient output serializations like TOON alongside JSON and YAML, cutting context-window overhead while giving agents deterministic pre-change impact analysis directly inside their execution loops. And our newest project [`mesheryctl-axi`](https://github.com/meshery-extensions/mesheryctl-axi) takes this further by providing a dedicated Agent eXecution Interface (AXI) built specifically for autonomous systems—offering token-efficient TOON list and view reporting, definitive empty states, structured errors, actionable next-step suggestions, and strictly non-interactive execution, making it the preferred entry point over raw `mesheryctl` for agent workflows.

Beyond our AI initiatives, the architectural roadmap focuses on scaling core infrastructure lifecycle operations through dynamic, model-driven orchestration. We are expanding runtime model generation from OCI registries and remote Helm charts, enabling seamless onboarding of custom resources while strengthening our semantic relationship engine to enforce policy and simulate changes before reconciliation. MeshSync is evolving with tiered discovery and composite fingerprinting to deliver near-instant, multi-cluster state synchronization at minimal resource cost. Paired with native OCI packaging for versioning designs, granular workspace boundaries for platform teams, and automated visual diff snapshots directly in pull requests, Meshery is set to make multi-cluster fleet management faster, visual, and collaborative at scale.

## Celebrate with Us at KubeCon + CloudNativeCon North America 2026!

Incubation is just the beginning of our next chapter, and we want to celebrate this momentum with you next month. Whether you are a long-time user or looking to make your very first open-source contribution, come connect with the maintainers and the community at the upcoming KubeCon + CloudNativeCon North America 2026 events:

<div class="event-cards">
  <!-- Project Lightning Talk -->
  <div class="event-card event-card--lightning">
    <div>
      <div class="event-card__date">
        Monday, November 9 &bull; 12:20 PM
      </div>

      <h3 class="event-card__title">
        Meshery: Your Cluster as a Knowledge Graph, Not a Pile of YAML
      </h3>

      <p class="event-card__location">
        Hyatt Regency | Level 4 | Regency Ballroom B-D
      </p>

      <p class="event-card__speakers">
        Yash Sharma, UiPath
      </p>
    </div>

    <div class="event-card__tags">
      <span class="event-card__tag">
        Project Lightning Talks
      </span>
    </div>
  </div>

  <!-- Contribfest -->
  <div class="event-card event-card--contribfest">
    <div>
      <div class="event-card__date">
        Thursday, November 12 &bull; 1:50 PM
      </div>

      <h3 class="event-card__title">
        Meshery Contribfest: Ship Your First PR to a CNCF Cloud Native Manager
      </h3>

      <p class="event-card__location">
        Salt Palace | Level 2 | 255 D
      </p>

      <p class="event-card__speakers">
        Yash Sharma, UiPath; Lee Calcote, Layer5, Inc.; Hussaina Begum Nandyala, Netskope; Shivay Lamba, Qualcomm; Sangram Rath, OD10 Ventures
      </p>
    </div>

    <div class="event-card__tags">
      <span class="event-card__tag">
        🤖 <span>Contribfest</span>
      </span>
    </div>
  </div>
</div>

We are incredibly proud of what this community has accomplished together. Stop by our events, meet the team, and let's keep building the future of cloud native management.
