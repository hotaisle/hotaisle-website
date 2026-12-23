---
title: "When can I rent an MI355X from Hot Aisle?"
slug: "hot-aisle-mi355x-plan"
publish: true
metaTitle: "When can I rent an MI355X from Hot Aisle?"
metaDescription: "How Hot Aisle plans to finance its first 128 AMD Instinct MI355X GPUs and make them available on demand, one GPU at a time."
metaKeywords: "Hot Aisle, AMD Instinct MI355X, MI300X, on-demand GPU rental, GPU cloud, financing"
author: "Jon Stevens"
date: "12/22/2026"
description: "I want you to be able to rent a single AMD Instinct MI355X for as little as one minute. Here’s why we’re looking for a lead investor to help us raise $50 million."
featured: false
tags: [ "Thoughts", "GPU" ]
---

I get some version of that question almost every day, usually from someone who wants to rent one on demand. Any date I give you now would be a guess, but if we start today, I’d plan on three to six months.

The biggest holdup has been financing.

A lot of the lenders I talk to want to see signed long-term contracts before they’ll finance the hardware. They want to know where the money for the monthly payments will come from.

Say I find one customer willing to rent all 128 MI355Xs in our first cluster for three years. That contract would make it a lot easier to finance the cluster. It would also leave us with zero GPUs to rent on demand. That’s the problem in the market today. Nobody can get access to MI355Xs on demand because they’re already rented out!

I want you to be able to rent a single AMD Instinct MI355X for as little as one minute.

That’s why we’re looking for a lead investor to help us raise $50 million. We’d use that capital as collateral so we can lease the hardware without promising all the GPUs to someone else up front.

## Where do the first machines go?

Right next to the ones we already own. I’d like to quit paying for power we aren’t using. We’re only using about a third of the power we committed to, and we have room for more equipment.

Today, we have 16 Dell servers with eight MI300Xs each. That’s 128 GPUs. We keep one server as a hot spare, which leaves 120 GPUs in production.

Here’s the plan.

1. Install 128 MI355Xs alongside the MI300Xs.
2. Move customers over, sell the MI300X servers and put another 128 MI355Xs in that space. We’d have 256 GPUs installed at that site, twice as many as we have today.
3. In parallel, find a second data center for a third cluster.

Before you can rent that first MI355X, we need to secure financing, confirm power and cooling for the new machines and get a delivery schedule. I’ve had hardware quotes that were only good for a week. That’s why I’m using three to six months for planning and holding off on giving you a launch date.

## Why stick with AMD and move to the MI355X?

Three years ago, I thought it was crazy that something as important as AI might end up depending on a single hardware vendor. So we started an AMD cloud.

I could barely give the compute away. Just about everybody I talked to had already built their software around NVIDIA and CUDA. As AMD’s software got better, more people were willing to try their own code on our machines. Now they’re asking me for the next generation.

An MI300X has 192 GB of HBM3 memory. An [MI355X](https://hotaisle.xyz/mi355x) has 288 GB of HBM3E, plus FP4 and FP6. Ask anybody who’s ever run out of GPU memory loading a model how much they’d like another 96 GB.

![Illustration of an eight-GPU MI355X board with copper cooling plates, black coolant lines and two exposed chips.](hot-aisle-mi355x-plan/mi355x-board.png "modal")

We’ve had requests for [more than 3,000 MI355Xs](https://hotaisle.xyz/investors). One inquiry alone was for 1,000. Some of those folks want a long-term deal. A lot more just want to kick the tires and see how the GPUs perform.

I’ve chosen to focus on renting GPUs on demand. I think that’s less risky over the long haul. The more people I can rent our first 128 MI355Xs to, the less I have to rely on any one of them to cover the monthly lease payment.

## Why is on-demand access so important?

One team I spoke with was thinking about building an inference service. By the time we got on the call, they’d already been testing GPUs on Hot Aisle for a few days. How do you commit to three years on a particular GPU when the whole point of renting it is to find out if you even want it?

They also told me why they couldn’t rely on [Spot](https://hotaisle.xyz/blog/from-time-sharing-to-spot-compute). The provider could take back the GPU in the middle of a paying customer’s request.

So, that’s who I built Hot Aisle for. You put money in your account, start a virtual machine (VM) and SSH in. We deduct credits by the minute. You decide when to release the VM. Another person can use our API to take it as soon as it has been reset.

Somebody asked me how many days’ worth of compute people prepay for. Days? Some put in just enough to cover eight hours on a bare-metal server, then turn around and do it again. Others have us invoice them a month in advance. We handle both cases equally well.

## Couldn’t you use one big contract to finance the first cluster?

That’s the deal a lot of lenders want to see. But say I give an AI startup a substantial discount in exchange for a three-year commitment. They put some money down and pay me monthly for the rest. I’ve just made a pretty big bet on my ability to pick which AI startups will still be around in three years. And we all know nobody can predict the future.

If that startup goes under in year two, I still have to make the payments on the equipment. They could also decide they don't need as much compute as they thought. Leaving me scrambling to find another customer that needs the exact configuration.

I’ve been on the internet since 1991. I lived through the dot-com bust. I can believe demand for AI will keep growing and still expect a bunch of AI companies to go out of business in the next few years.

Even a company that’s doing well might figure out how to run the same job on 10 GPUs instead of 100. With on-demand rentals, they can give us 90 back and keep paying us for the 10 they need. I'll easily find another customer thanks to my lowest friction offering.

## Who pays for the other 90 GPUs?

We do, until we rent them to somebody else. The question is whether we earn enough per hour to cover that idle time.

It’s like running a hotel. If you want the same room every night for three years, you’re going to ask me for a pretty substantial discount.

![A brass hotel bell and a key with a chip-shaped emblem sit in front of room keys and a server rack.](hot-aisle-mi355x-plan/gpu-hotel.png "modal")

Let’s use round numbers. Say I can get $3 per GPU-hour on a three-year contract. That’s $72 a day. At $6 an hour on demand, I need to rent that GPU for 12 hours to bring in the same $72.

If you only need it for two hours, you spend $12. I’ve got the other 22 hours to find 10 more hours of business. That’s my job.

In that example, 50% paid utilization matches the contract revenue. Whether I make a profit depends on what it costs to finance and run the machine, including the time it sits idle.

Early on, we were forced to match somebody else’s $1.99 price and spent about a year losing money. In July, things shifted. Demand was high enough that [we raised the price of new MI300X VMs](https://hotaisle.xyz/blog/why-we-raised-our-mi300x-price) to $2.99 per GPU-hour and 8x bare metal to $3.39. For somebody doing a 20-minute test on a single GPU, the difference was about 33 cents.

For us, that extra dollar an hour changed the business overnight. We lost a few customers, gained a lot more and became profitable in August.

## What happens when a big customer leaves?

It hurts. More than 500 customers across 52 countries have paid to use Hot Aisle. A handful of them still account for most of our revenue, but we’re reaching more customers as the business matures.

Sometimes a customer finishes a training run. Sometimes they want to move up to a GPU we don’t have yet. What matters to me is how quickly we can rent those machines again.

Say someone gives back an eight-GPU server. We can offer the whole machine to another customer or set it up for smaller VMs. Now the next person who rents from us might only need one GPU. We can offer what people want to pay us money for.

People find us through other developers, my posts on X and, more recently, ads. As soon as the machine is ready, the next customer can rent it through the console or the API without waiting for me to answer an email.

If nobody shows up, we eat the cost of that idle time. That’s the risk of the business, but a large, diverse group of customers is better than just a few big ones.

## How do three people run all of this?

One of the three of us runs finance. That leaves my co-founder Clint and me to build and run the cloud.

If one customer rents a server for a month, we set it up once. If 30 different customers rent that same server over the course of a month, we have to set it up 30 times. That’s a lot of work if you’re doing it by hand.

Take something as simple as connecting two [bare-metal servers](https://hotaisle.xyz/pricing) so you can run a training job across both of them. Until recently, Clint had to copy and paste a configuration into the network switch. He automated that. Now the network gets set up as part of the rental, even if Clint’s asleep.

![An unattended monitor shows two servers connected through a switch while an orange cat sleeps on the windowsill.](hot-aisle-mi355x-plan/automated-networking.png "modal")

We’ve spent a good chunk of the last three years automating that sort of work, one step at a time. We built hotOS to assign you a machine, give you access, track your usage, bill you and get the machine ready for the next customer when you’re done.

When we bought the servers, we also signed a contract with Dell for on-site support. If something breaks, a local technician goes to the data center to fix it. In the two years since we installed those servers, we haven’t had to go back. One less employee to hire.

That’s why I’m comfortable doubling the number of GPUs at this site without increasing the size of our team.

## If you’re profitable, why do you need $50 million?

We bought the first fleet outright with funding from one investor. We have no debt and a decent amount of cash in the bank. I’d love to pay for the next cluster out of our profits. But with each cluster costing roughly $20 million, you’d be waiting a long time for that GPU.

This time, I want to lease the hardware. Most of the $50 million would serve as collateral for leases across all three clusters. We’d use some of the cash to put down deposits and get the sites ready. We’d take on the monthly bills as we deploy and generate revenue as soon as the equipment is online.

## Why raise it all up front if you’re going to deploy in stages?

I don’t want to start this whole process over again as soon as the first cluster fills up.

We’ve talked about raising smaller amounts through convertible notes, taking out equipment loans or paying a lender back with the cash the machines generate. My preference is to line up the backing now and agree on what we need to show an investor before we order the next cluster.

One idea I’ve floated is to make financing for the next cluster available once we hit 90% utilization. But how long should we have to stay there?

We had a week in October when just about every MI300X was rented out. December has been a lot quieter. Before taking on another lease, I’d want to look back over several months to see how many GPU-hours we billed for, how much we collected and what we kept after expenses. We can even match what we billed for a rental to the power the machine used, right down to the plug on the server.

Then I want to take the money we make and put it right back into more compute. Compound our growth over time.

## How big can you get doing this 128 GPUs at a time?

Once we’ve opened a second site, I want to start bringing several sites online in parallel. That’s how we can go from 16 servers in one data center to a [global inference network](https://hotaisle.xyz/blog/case-for-small-distributed-on-demand-ai-compute).

![An imagined network connects three small data centers around a bay at dusk.](hot-aisle-mi355x-plan/regional-inference.png "modal")

Ordering in smaller batches lets us spread our purchases out over time and pick the right hardware for each site. If last year’s GPU runs your model beautifully and costs us less, I’m perfectly happy to deploy it. No point in buying at the top of the market when we can wait a few months for supply chains to ease up.

We also have more options for where to put the machines. If you’ve got half a megawatt to a megawatt of power available, I’d love to talk about joining forces. We’ve got the software, the customers and the experience to run the hardware. Let's control the entire margin together.

## What does that get me as a customer?

Say you have a batch of client documents to process every Friday. You want to run an open model close to where those files live.

You can already use [Will it fit?](https://hotaisle.xyz/will-it-fit) to figure out how many MI300Xs you’ll need. Our [private inference recipes](https://hotaisle.xyz/recipes) give you a cloud-init configuration or instructions for your agent to run a model on one of our VMs.

As we add locations, I want you to be able to pick where that VM runs. Your agent could start it with a dedicated GPU and the inference software already tuned for your model. You’d get the inference endpoint and SSH access to the machine behind it. You could see what’s running and set your own firewall rules.

We bill by the minute. How many tokens you generate in that minute is up to you. When the job finishes, your agent can release the VM.

Right now, we delete the VM’s disk when you end the rental. I want you to be able to keep that disk and pick up where you left off the following Friday. You’d pay for storage between runs, and I could rent the GPU to somebody else all week.

If that batch job can handle interruptions, I’d also like to give you the option to run it on Spot. You can retry a batch of documents a lot more easily than you can explain a dropped request to a paying customer.

That brings me back to the first 128 GPUs. If I promise them all to one customer to get the hardware financed, I’ll have to turn you away on Friday.

## Who’s going to lead the round?

I’m still looking for a lead investor. The two responses I’ve heard most often are “You’re too early” and “We don’t lead.”

Some of the investors I’ve talked to are interested in participating but can only follow. The lead doesn’t have to write the entire $50 million check. I need someone willing to dig into the business, set terms and put their own money behind the expansion.

If you can [lead the round](https://hotaisle.xyz/investors#investor-inquiry), let’s talk. If you know someone who can, [please introduce us](https://hotaisle.xyz/investors#investor-introduction).

I’d really like to start answering that first question with a link to a machine anyone can rent.
