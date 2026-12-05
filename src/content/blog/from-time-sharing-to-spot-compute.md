---
title: "From Time-Sharing to Spot Compute"
slug: "from-time-sharing-to-spot-compute"
publish: true
metaTitle: "From Time-Sharing to Spot Compute | Hot Aisle"
metaDescription: "A short history of shared compute, what Spot instances actually are, and why a large GPU capacity contract is a different product."
metaKeywords: "time-sharing, spot compute, spot instances, GPU cloud, on-demand compute, cloud history"
author: "Jon Stevens"
date: "12/04/2026"
description: "We've been finding ways to share expensive computers for decades. The word spot is useful only if it tells you what happens to your job."
featured: false
tags: [ "Thoughts", "GPU" ]
---

I keep seeing “spot compute” used as if it tells you what you are buying. Can you start one machine right now? Can the provider take it back? Do you have to sign a contract? Those answers matter more than the label.

Compute has always been expensive, and an idle machine still draws power and loses value. For more than 65 years, we've been finding ways to put that unused capacity to work.

## When a computer filled a room

Early computers often ran jobs in batches. You handed over a program, waited your turn, and got the results later. Most people couldn't afford a machine of their own. Owners had every reason to keep theirs busy.

In 1959, John McCarthy proposed sharing a computer's processing time among multiple users. MIT's [Compatible Time-Sharing System](https://people.csail.mit.edu/saltzer/Multics/CTSS-Documents/CTSS_50th_anniversary_web_03.pdf) demonstrated the idea in 1961. It switched between jobs so people at separate terminals could work interactively on the same machine.

By the 1960s, companies were selling computer access as a service. Time-sharing described how the machine worked. Selling access was the business.

## Renting compute became self-service

In 2006, [Amazon launched EC2](https://aws.amazon.com/about-aws/whats-new/2006/08/24/announcing-amazon-elastic-compute-cloud-amazon-ec2---beta/). In his [shareholder letter that year](https://ir.aboutamazon.com/files/doc_financials/annual/2006AnnualReport.pdf#page=3), Jeff Bezos described AWS as a new business for developers who had asked for help with storage and compute. Amazon had learned how to run infrastructure at scale while building its own site. EC2 let developers boot a virtual server in minutes, scale with demand, and pay for what they used rather than buy enough machines for their busiest day. Cloud computing did not invent shared infrastructure. It made renting it self-service.

“On demand” described the customer's ability to ask for capacity when needed. The provider still owned the machines and paid for them between customers.

We built Hot Aisle on the shoulders of giants. We follow AWS's basic approach for GPUs: run the infrastructure, let developers provision it themselves, and charge for what they use. A customer can start a VM and pay by the minute without committing to years of capacity. We carry the utilization risk. I think that's where it belongs.

## Selling spare capacity as Spot

In [commodity markets, “spot”](https://www.cftc.gov/LearnAndProtect/AdvisoriesAndArticles/CFTCGlossary/index.htm) means immediate delivery and payment. In [2009, AWS introduced Spot Instances](https://aws.amazon.com/about-aws/whats-new/2009/12/14/announcing-amazon-ec2-spot-instances/) to sell unused EC2 capacity. Customers bid for it, and their instances ran while their bid met the Spot price.

Google later used the more literal name [“preemptible VMs”](https://cloud.google.com/blog/products/gcp/introducing-preemptible-vms-a-new-class-of-compute-available-at-70-off-standard-pricing) for a similar offer. AWS [removed the need to bid](https://aws.amazon.com/blogs/compute/new-amazon-ec2-spot-pricing/), but kept the important condition: [it can reclaim a Spot instance](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-spot-instances.html) when it needs the capacity. AWS [aims to give two minutes' notice](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/spot-instance-termination-notices.html) before stopping or terminating one, though the notice is best effort.

For the GPU workloads I care about, Spot is good for the provider and bad for the customer. The provider gets paid for otherwise idle hardware and keeps the right to take it back. The customer might get a lower rate but has to plan for checkpoints, retries, reloading models, or backup capacity. Lost training work or dropped inference requests can eat up the savings quickly. A batch job that restarts cheaply may be worth running on Spot. For development and inference, I would rather the provider carry the utilization risk.

## Why on-demand (and spot) takes so much software

One customer renting a fixed block of GPUs is hard enough. Serving hundreds of customers who can show up, launch a VM, and leave whenever they want is a different job. Each machine has to be provisioned, isolated, metered, and safely returned to inventory. Credentials and customer data cannot follow it to the next person. Those handoffs have to work without an employee managing each one.

AWS has spent [two decades](https://aws.amazon.com/blogs/aws/happy-20th-birthday-amazon-ec2/) refining the software and operations behind self-service compute. Its internal systems are not a product a new GPU cloud can install in its own data center. You can buy pieces, but you still have to build and secure the service that connects them. I think that helps explain why the neocloud business leans so heavily on reservations and long contracts, even when providers also offer on-demand VMs. [CoreWeave, for example, says](https://www.sec.gov/Archives/edgar/data/1769628/000176962826000104/crwv-20251231.htm) its customers generally buy capacity through multi-year commitments.

We built that automation at Hot Aisle, which is how I know it wasn't easy to accomplish. Especially with a team as small as ours. Our software (hotOS) handles machine setup, isolation and access, usage and billing, and returning GPUs to the pool when a customer is done. It took years, and it is work we have to keep doing. But it is what lets a developer use a GPU for a minute or an afternoon without negotiating for a block of capacity first.

## What Elon is calling spot

On [SpaceX's October 2026 earnings call](https://s21.q4cdn.com/184289198/files/content_files/SpaceX-Third-Quarter-2026-Webcast-Transcript.pdf), Elon Musk said they wanted to rent compute at “effectively the spot-market rate.” In the same answer, he argued for “short-term contracts.” He was describing how to price and allocate large amounts of compute between internal work and outside customers.

In its [May 2026 filing](https://www.sec.gov/Archives/edgar/data/1181412/000162828026036936/spaceexplorationtechnologi.htm), SpaceX described Anthropic agreements for capacity across Colossus and Colossus II at $1.25 billion a month through May 2029. Either party could terminate on 90 days' notice. SpaceX said the arrangement monetized unused capacity while leaving room to reallocate compute to its own work later.

That looks like a large capacity contract to me. An AWS-style Spot service takes more than spare GPUs: it needs the provisioning, isolation, metering, and secure handoffs described above to serve many short-lived customers. The public terms describe a block of compute with a 90-day termination clause, with no indication of that kind of self-service product. I read “spot-market rate” as a pricing description, not evidence that SpaceX is selling interruptible Spot VMs.

I suspect some of that capacity fills unused reservations or gaps between big training runs. That's my read. The filing says “unused capacity”; it doesn't tell us how SpaceX schedules those GPUs.

## Ask what happens to the machine

When someone offers you “spot compute,” ask what they are selling. How much can you get, and for how long? Can they take it back during a job? How much warning will you get? Can the price change while you run?

It could be an interruptible VM, a short-term block contract, or ordinary on-demand compute at a discount. Each has its uses, but the risks are different.

If the VM can disappear with little warning, say that. If it's a giant block of GPUs with a 90-day termination clause, say that too. Customers can plan around either one when they know what they're buying.

Time-sharing opened expensive computers to more people, and EC2 made that access self-service. Building our own operating software is what lets Hot Aisle offer that flexibility with GPUs. Spot Instances let providers sell spare capacity while customers absorb the interruption risk. If someone is offering Spot, the customer should know exactly what happens when the provider wants the machine back.
