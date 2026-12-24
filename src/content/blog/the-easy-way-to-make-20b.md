---
title: "the easy way to make $20b"
slug: "the-easy-way-to-make-20b"
publish: true
metaTitle: "the easy way to make $20b"
metaDescription: "How Hot Aisle could get from a nickel a minute to $20 billion by renting AMD GPUs on demand to hundreds of customers."
metaKeywords: "Hot Aisle, AMD Instinct, MI300X, MI355X, on-demand GPUs, GPU utilization, inference"
author: "Jon Stevens"
date: "12/24/2026"
description: "I’ll rent you an AMD MI300X for about a nickel a minute. How the hell do I get from there to $20 billion? A lot depends on what happens when you give me that GPU back."
featured: false
tags: [ "Thoughts", "GPU" ]
---

*This one got a little long. Sorry about that. I think it’s worth the read for anyone interested in the compute industry. Happy Holidays!*

I’ll rent you an AMD MI300X at Hot Aisle for [about a nickel a minute](https://hotaisle.xyz/pricing). That’s our on-demand rate. The newer MI355Xs rent for more, but let’s stick with the nickel for a minute.

Let’s say five years from now somebody pays $20 billion for the company.

How the hell do I get from a nickel a minute to $20 billion?

Well, a lot depends on what happens when you give me that GPU back.

I could save myself a whole lot of work by renting it to one customer for three years. Of course, anybody willing to pay me for every minute of those three years is going to want a discount.

Say they offer me four cents a minute. They’re paying for all 60 minutes whether they use the GPU or not. That’s $2.40 an hour.

At a nickel a minute on demand, I can collect the same $2.40 in 48 minutes.

That extra penny a minute just bought me 12 minutes to find the next customer.

I’d rather take my chances with hundreds of customers than bet on one company paying me for three years.

If I average 48 paid minutes an hour, that’s 80% utilization. Keep that up for a year and I’ve sold 7,008 of the 8,760 hours on that GPU.

How much do I get to keep for each of those hours?

Let’s say I clear a buck for every hour I sell. That’s after paying for the equipment, financing, power, people and taxes. I’ve eaten the cost of the idle time too.

That’s $7,008 a year in profit on one GPU.

## I’m going to need a few more GPUs

Now let’s go back to the $20 billion. If somebody’s willing to pay 20 times earnings for Hot Aisle, I’ve got to show them a billion dollars a year in profit.

At a buck an hour, I need to sell a billion GPU-hours a year.

If I can sell 7,008 hours a year on one GPU, I only need about 143,000 GPUs.

It’s amazing how easy this is when I get to pick the numbers. Cut my profit to 50 cents an hour and now I need twice as many GPUs.

The reason 143,000 caught my eye is that I’ve already run [150,000 AMD GPUs across seven data centers](https://hotaisle.xyz/blog/case-for-small-distributed-on-demand-ai-compute). We were mining Ethereum.

I knew exactly what I was going to do with GPU number 150,000. Same thing I did with the first one.

We got paid in ETH for mining blocks. We didn’t have a single customer renting time on those GPUs. Life was a lot easier back then.

When Ethereum [switched to proof of stake on September 15, 2022](https://ethereum.org/roadmap/merge/), the GPUs still worked just fine. The one job we were getting paid to do went away overnight.

This time around, I’d like to sell those 7,008 hours a year to a whole bunch of people doing different things on the same hardware.

Say you want to rent a GPU from me for an hour to run your model. You want to know which chip will give you the most tokens for your money. I want to know that too. I’ve also got to figure out who I can rent that same chip to for the other 7,007 hours.

## General Compute and Marlowe are doing it the hard way

[General Compute](https://www.generalcompute.com/) and [Marlowe](https://www.marlowe.ai/) are two new companies selling alternative compute. Given the lock NVIDIA has on this market, I can see why investors are frothing at the mouth. I’m just not convinced their investors understand how much risk is involved.

Say you’re running inference on NVIDIA GPUs today. Both companies want to show you how much faster or cheaper they can run your model if they move some or all of the work to other chips.

General Compute’s plan is to use NVIDIA GPUs to read your prompt and specialized chips from Cerebras, SambaNova or Positron to generate the answer. You can pay them to guarantee a certain number of tokens per second or rent the hardware. As for what that’ll cost you, [their pricing page](https://www.generalcompute.com/pricing) says “Book a call.”

Marlowe starts with your application, figures out which chips to use and how to network them, and then tunes the software to get the most out of the hardware. [AMD and Etched](https://www.marlowe.ai/introducing-marlowe.html) are two of the companies they’re working with, so we know at least half their plan is based in reality.

If I’m running a coding assistant that handles 100 million requests a month, I’m happy to talk to either company. Knock a penny off the cost of each request and you’ve just saved me a million bucks a month.

I’d take that deal all day long as a customer. I’d also pick up the phone if somebody offered to save me another penny.

Enjoy the race to zero.

As for Hot Aisle, I have zero interest in competing with either company to sell you inference on a mix of specialized chips. Some of those chips haven’t been in production at scale for very long.

That probably sounds a little odd coming from a guy who started an AMD cloud. AMD’s an alternative to NVIDIA too. The difference is that those companies start with your workload and figure out which chips to buy. I start with one kind of GPU and figure out how many different people I can rent it to.

I think both companies will sell a hell of a lot of compute. I’m a lot less convinced either one will ever turn a profit.

General Compute raised [$100 million in its Series A](https://www.generalcompute.com/blog/general-compute-100m-series-a). Marlowe raised [$277 million in its seed round](https://www.marlowe.ai/introducing-marlowe.html).

You’d laugh if you knew how little we’ve raised to get this far. This matters when your focus is on profit, instead of hype.

Now suppose I’m the one promising to save you a penny a request. Here’s where it gets expensive for me.

Once I’ve figured out the right mix of chips for your model, I still have to decide how many of each to buy. You can change models a whole lot faster than I can pay off the hardware.

Suppose you agree to rent those machines for three years. By the time your lease is up, I might need a completely different mix of chips to save you that same penny on your new model.

I’ve still got all the hardware I bought for your old model. The “AS” in ASIC stands for “application-specific.” The more specialized the chip, the fewer people I can rent it to. The more complicated sales are.

If I’m sold out of the chip you want and I’ve got two racks of something else sitting idle, how much work is it going to take to get your code running on what I have available?

Now let’s say I’ve got exactly the chip you want and the damn thing breaks. Where’s my spare?

Take Cerebras. [They get all their wafers from TSMC](https://www.sec.gov/Archives/edgar/data/2021728/000162828026073494/cbrs-20260930.htm). They have to place their orders well in advance and they don’t have a guaranteed long-term allocation.

I figure that’s one reason the smaller ASIC companies are under so much pressure to grow. The bigger your orders, the more pull you’ve got when you ask a manufacturer to set aside capacity for you.

Cerebras has done some [pretty clever engineering](https://www.cerebras.ai/blog/how-to-yield-at-wafer-scale) to route around bad cores on a wafer. But suppose a defect turns up in a whole batch of systems and the only fix is to replace the processors. How many spares does Cerebras have sitting on a shelf? How many other people are calling about the same problem?

In the meantime, I’m the one who promised you a certain number of tokens per second. How long are you going to wait for me to get my machines fixed?

The hardware doesn’t even have to break for my math to change.

Look at [what happened with Groq](https://groq.com/newsroom/groq-and-nvidia-enter-non-exclusive-inference-technology-licensing-agreement-to-accelerate-ai-inference-at-global-scale). In December 2025, NVIDIA licensed Groq’s inference technology. Groq’s founder and president went to NVIDIA, and [Axios reported that most of the staff would be joining them](https://www.axios.com/2025/12/28/nvidia-groq-shareholders). Groq stayed independent. As far as I’m concerned, the company got gutted.

If I’d been running General Compute or Marlowe and had just written Groq a big check for hardware, I’d have been on the phone the next morning. Who’s going to support the machines I just bought? Am I still getting the next batch on time?

Say I figured it would take me three years to get my money back. If I lose the first six months getting your model running on a different chip, I’ve got 30 months left. Now I need to clear 20% more every month just to stay on schedule.

Risk > Reward.

## Why I’m sticking with AMD

I’d much rather put my eggs in the AMD basket than spread that money around a bunch of different ASIC companies. Worst case, I’d even leave the door open to NVIDIA as a last resort. And yes, we’ve got a great relationship with NVIDIA.

At Hot Aisle, we’ve intentionally stuck with one GPU platform, AMD Instinct, and one server supplier, Dell. We’ve got 16 identical [Dell PowerEdge XE9680s](https://hotaisle.xyz/mi300x) at [Switch in Grand Rapids, Michigan](https://hotaisle.xyz/datacenter), each with eight MI300Xs. We rent out 15 of those servers, or 120 GPUs.

AMD GPUs break too. I can tell you exactly where my spare is. That 16th server can take the place of any of the other 15 while Dell fixes the one that broke. We’ve got next-business-day service through Dell ProSupport. They haven’t let us down.

I figure AMD and Dell have a lot more pull with their suppliers. I’m not going to lose sleep wondering whether I can get a broken MI355X replaced or whether AMD’s going to get sold off to NVIDIA.

Buying 16 identical servers makes me pretty dependent on AMD and Dell. It also means that when my co-founder Clint figures out how to automate something on one server, he’s done it for every server we own.

Keeping things simple is a big deal around here. Clint and I don’t have to engineer a new cloud around every chip that comes along. We know which GPUs customers are willing to pay for, so we go put those in a rack. Our software treats them just like the rest of the GPUs in the cluster.

I’m also happy to let AMD worry about porting the next big open model. I figure [the world’s second-largest maker of AI accelerators](https://mbiz.heraldcorp.com/article/10868877) has a pretty good incentive to make sure it runs on the GPUs they sell me.

Take Qwen 3.5. It didn’t exist when we bought those 16 servers. AMD worked with Alibaba to [get it running on the MI300X the day it came out](https://www.amd.com/en/developer/resources/technical-articles/2026/day-0-support-for-qwen-3-5-on-amd-instinct-gpus.html).

Just like that, you’ve got one more reason to rent a GPU I already own. The next guy I rent it to might have absolutely no use for Qwen.

## How do you bill for fluid dynamics by the token?

Dr. Moritz Lehmann [ran FluidX3D on one of our eight-GPU servers](https://hotaisle.xyz/blog/dr-moritz-lehmann-linkedin-hot-aisle-8x-amd-mi300x-fastest-fluidx3d-cfd). His simulation peaked at 205 billion lattice updates per second.

I don’t have a price for a million lattice updates. I’ve got a price for an hour on that server.

Clint and I built hotOS so we can give somebody the whole machine, get it back, clean it up and rent the GPUs out individually without either of us having to get out of bed. Getting that to work reliably has taken us the better part of three years.

It’s taken feedback from hundreds of customers doing all sorts of different things with the same hardware. They’ve told us exactly what they wanted and why.

That diversity is our strength. It’s also our moat. You can use AI to copy a feature in hotOS. You can’t use it to copy [the relationships we’ve built with those customers](https://x.com/no_stp_on_snek/status/2135817505058828643).

Let’s say you’re the next person to rent one of those GPUs. Remember when I gave myself credit for renting it to you for a whole hour? I never asked you how long you needed it.

At 10 a.m., you spin up a virtual machine, SSH in and try [running your own coding assistant](https://hotaisle.xyz/blog/opencode-vllm-hotaisle). At 10:20, you give me the GPU back.

We bill by the minute. At [$2.99 per GPU-hour](https://hotaisle.xyz/pricing), you just spent about a buck. I’ve only sold 20 minutes of that first hour.

## Who pays for the other 40 minutes?

I do, until I rent that GPU out again.

Remember that offer of four cents a minute? You’ve already paid for 20 of the 48 minutes I need to bring in the same $2.40. I’ve got 40 minutes to sell another 28.

And if you come back tomorrow morning at 10, I’d like to help you finish by 10:10.

Say we work with you to optimize your model. Now you can get twice as many tokens out of that same GPU in 20 minutes for a buck. Or you can do yesterday’s work in 10 minutes for 50 cents.

How the hell am I going to make a billion dollars a year helping you cut your bill in half?

Most of the pitches I hear these days are about how cheaply somebody can sell you optimized inference. I’d like to help the people who did the optimization sell that inference themselves.

In this case, that’s you.

What if the next person who came to Hot Aisle to run that model could pay you to use your optimized version? All they’d have to do is point their coding assistant at your endpoint.

Say a thousand customers take you up on it. They get faster inference. You get paid for the work you did. And I’m still renting you that GPU by the minute.

A few months go by. It’s 10:20 in the morning and your GPU is busy answering requests from all those customers. Guess who rented the other 40 minutes from me? You did. You might even be asking me for a second GPU.

That’s where we’re headed. I want it to be just as easy for you to earn your first buck on Hot Aisle as it was to spend one. We’ve spent three years building the platform to make that possible, with zero debt and just three employees. Good luck copying that today.

## When do I call Dell?

Today, I need to finance more GPUs to grow the business. Try explaining to a lender that at 10:20 on that first morning, I have no idea if you’ll ever spend another dime with me.

That’s my risk. I can afford to be wrong about the guy who spent a buck. I’d hate to be wrong about the guy I bought 128 GPUs for.

The lenders I talk to want me to find one company willing to rent the whole cluster for three years before they’ll finance it. I give that company a substantial discount to win the business, and the 40 minutes become their problem.

What happens if that customer goes under in year two? I’ve still got a payment to make every month and now I’ve got a whole cluster to rent out.

I’ll take my chances on the 40 minutes. I’ve got a lot more control over how quickly I rent a GPU again than I do over how well somebody else runs their company.

So what can I show a lender? [More than 500 customers in 52 countries](https://hotaisle.xyz/investors) have paid us to use those 15 servers. We became profitable in August and even have enough in the bank to start paying our investor back.

I’ll be the first to admit that a handful of customers still account for most of our revenue. I’ve got more work to do there. But it’s a different handful than the one we started with.

That’s what I like about the churn we’ve seen. We’ve been able to find new customers for the same GPUs our biggest customers gave back.

We had a week in October when just about every GPU was rented. December’s been quieter, which I’d expect this time of year. Which month do I plan around?

I can look at several months of rentals and see who came back, what they paid us and what it cost us to run their jobs, right down to the power draw at the plug. Then I can take my biggest customer out of those numbers and ask myself if I’d still buy another 128 GPUs.

If the answer’s yes, the people who keep paying us just told me it’s time to call Dell. I think that’s a whole lot less risky than counting on one customer to keep paying me for the next three years.

I already know what I want to order. Our customers have been asking for MI355Xs and [I want to upgrade our whole fleet](https://hotaisle.xyz/blog/hot-aisle-mi355x-plan).

In Grand Rapids, we’ve got room for the first 128 MI355Xs right next to our MI300Xs. We’re already paying for power we aren’t using.

Once we’ve moved our customers over, I’ll sell the 16 MI300X servers and replace them with another 128 MI355Xs.

We’ve collected more than two years’ worth of rental revenue on those MI300X servers. They’ve depreciated on the books, and in this market I can still sell them for nearly what I paid for them. I expect the MI355Xs to hold their value just as well.

Depreciation isn’t always a bad word.

That upgrade gets us to 256 MI355Xs in the same building, twice as many GPUs as we have today.

At the same hourly rate and utilization, we’d double our rental revenue. I expect to get more per hour for an MI355X, so we could get there with fewer paid hours per GPU.

## Where do you put 143,000 GPUs?

Well, I’ve accounted for 256 of them.

It’s a hell of a lot easier to find room for 128 GPUs at a time than it is to find room for 143,000. Even so, that’s over 1,100 clusters.

We’d have to install clusters in several data centers at once and keep adding racks wherever the GPUs are booked solid. I wouldn’t even be considering that if we hadn’t automated so much of the work.

How do I pick the next location?

Let’s go back to that coding assistant you got up and running for a buck.

Say one of your thousand customers wants everybody at work to use your optimized model. There’s one catch. The company keeps its source code in a data center in Dallas, and that code can’t leave the building.

I could put all 143,000 GPUs in Michigan and I still couldn’t help you close that deal.

So I’d like an introduction to whoever runs that data center in Dallas. Have they got half a megawatt available and the cooling to go with it? How many other customers in the building have been asking them for GPUs?

Say you need eight GPUs to get started. Before I spend the money to put 128 in Dallas, I want to know who’s going to rent the other 120.

The nice thing about [running one cloud across a bunch of data centers](https://hotaisle.xyz/blog/case-for-small-distributed-on-demand-ai-compute) is that I don’t have to find all those customers in Dallas.

You’d specify Dallas in your API call. Somebody who’s been renting from us in Michigan could ask for the first available MI355X in either location.

The customers who care where their data lives give me a reason to put GPUs in Dallas. The ones who don’t care where their jobs run help me keep those GPUs busy.

Give me a few months of paid rentals and I can tell you what we made on those first 128 GPUs and whether I’d put another 128 in that building.

Think about how we ended up in Dallas. We helped you find customers for your model. You turned around and found us our next location.

## Why would anybody pay $20 billion for Hot Aisle?

In the Dallas example, our customer gets paid to run inference for a whole company. We get paid for eight GPUs.

Our first bill to that same customer came to a buck. Twenty minutes on a single MI300X in Michigan.

At 10:20 that first morning, the customer didn’t owe us another nickel. Every time they gave a GPU back, they were free to go somewhere else.

They kept coming back.

Five years from now, anybody interested in buying Hot Aisle is going to want to know how many customers we have like that and how much we make on those rentals.

If we sell a billion GPU-hours a year and clear a buck an hour, that’s a billion dollars in annual profit. If somebody’s willing to pay 20 times that, there’s your $20 billion.

That’s where I’d expect the buyer to push back.

“Jon, wouldn’t it be a hell of a lot cheaper to call Dell, buy 143,000 GPUs and do this ourselves?”

I’d love to be on that call when the buyer asks how much extra it’ll cost to include the customers.
