---
title: "I’ve got a marketplace in my inbox"
slug: "a-marketplace-in-my-inbox"
publish: true
coverImage: "./a-marketplace-in-my-inbox/header.png"
metaTitle: "I’ve got a marketplace in my inbox | Hot Aisle"
metaDescription: "Why I want people who optimize inference to sell their software by the minute on the same AMD GPUs they rent from Hot Aisle."
metaKeywords: "Hot Aisle, AMD MI300X, inference optimization, cloud-init, GPU marketplace, AI agents"
author: "Jon Stevens"
date: "12/25/2026"
description: "An inference engineer wants to benchmark her software. A developer wants a faster coding agent. I can rent each of them a GPU. How do I help them do business with each other?"
featured: false
tags: [ "Thoughts", "GPU", "Agents" ]
---

# I’ve got a marketplace in my inbox

If you email support at Hot Aisle, I read it.

If you don’t like the answer and want to escalate it to the CEO, I get to read it again.

I manage that address myself. Why the hell would I outsource the part of my job where people tell me exactly what they’re trying to do and what’s getting in their way?

For the past 3 years, I've seen everything that happens at this company. I get a ton of inbound from all sorts of people, often while they’re still trying to figure out if their idea will even work. I’m a bit of a canary in the coal mine for what’s going on in AI.

I went for a hike today and got to thinking about how much time I spend getting all these people to do business with Hot Aisle.

![The view from my hike, with oaks and pines on a grassy slope above layers of blue hills under low clouds.](a-marketplace-in-my-inbox/hike.jpg)

How much time have I spent helping them do business with _each other_?

Imagine I get two emails tomorrow morning.

The first is from Priya, an inference engineer who’s spent six months writing software that makes Qwen3 Coder run faster on an AMD MI300X. She wants to rent a GPU from me to benchmark her latest build.

The second is from Ben, a developer building a coding agent. His agent might send Qwen a few dozen requests to fix a single bug. All that waiting adds up. Ben wants to know how to get Qwen to run faster on an MI300X.

Well, Ben, you’ve got to meet Priya.

## Who’s going to rent the GPU?

In [my last post](https://hotaisle.xyz/blog/the-easy-way-to-make-20b), I wrote about how an engineer like Priya could sell inference directly to developers.

Priya rents a GPU from Hot Aisle and runs Qwen on it. She gives Ben the URL for her inference endpoint. Ben plugs that URL into his coding agent.

Ben pays Priya for each request his agent sends to her server. Priya pays Hot Aisle for every minute she rents the GPU, even if she goes all night without a single request.

And if Ben’s agent can’t reach Qwen at 3 a.m., whose phone rings?

Priya’s.

Somehow I’ve talked an inference engineer into running a 24-hour service. Maybe all Priya wanted to do was sell her software.

Why can’t Ben rent the GPU from Hot Aisle and license Priya’s software for exactly as long as he needs it?

We can already handle the installation. Priya puts the setup instructions in a [cloud-init file](https://recipes.hotaisle.app/private-inference/qwen3-coder.yaml?sha256=fcbd8685d57063b2bf0e6d77fca423eeb9e66980c5a4503e6b2d1d7e4900ae35) and sends Ben a link.

Ben pastes that link into our console when he rents a GPU. His virtual machine installs Priya’s software and starts Qwen on first boot. Now Ben runs his own inference endpoint.

For a real example of how that setup works, take a look at [Melissa Palmer’s walkthrough](https://hotaisle.xyz/blog/opencode-vllm-hotaisle). Melissa got OpenCode, a coding agent, talking to Qwen3 Coder on one of our GPUs using vLLM as the inference engine. She even published the cloud-init file she used.

Say I ask OpenCode, “How do I run the tests in this project?” If the answer is `bun test`, great.

Now I ask OpenCode, “Run the tests and tell me which ones failed.” This time I’m expecting test results.

For that second request, Qwen asks OpenCode to run `bun test` on my machine. That’s called a tool call. Melissa’s `--tool-call-parser qwen3_xml` setting tells vLLM how to recognize that request in Qwen’s output and pass it along to OpenCode as an action.

With the wrong parser, OpenCode might just display the request in my chat window. The tests never run.

Now I’m paying for GPU time while I debug a problem Melissa already solved.

## What would Ben pay for Priya’s recipe?

Melissa shared her setup for free. I’d like Ben to have the option of paying Priya for a setup she’s already tested, especially if her software can also cut the time it takes to run his coding agent.

Here’s the part we haven’t built yet. Priya could publish her recipe in a marketplace on Hot Aisle and set her own price. Let’s make up a number and say she wants a penny a minute.

Ben could look up Qwen3 Coder and see Priya’s software fee right alongside our GPU rental price. If he picks her recipe, Hot Aisle would send Ben one bill. We’d keep the rental income and pay Priya a penny for each minute of that rental.

We charge [$2.99 an hour for a single MI300X VM](https://hotaisle.xyz/pricing), billed by the minute. Say Ben usually rents a GPU for an hour to run his coding agent through a bunch of test cases. With Priya’s software, the whole job takes 40 minutes, including setup.

Hot Aisle gets $1.99 for the GPU. Priya gets 40 cents for her software. Ben pays $2.39, saves 60 cents and gets his results 20 minutes earlier.

I just talked myself into building a whole marketplace so I could make a dollar less on that rental.

## I’d like my dollar back

If that GPU sits idle for the next 20 minutes, I’m out the buck.

Remember why Priya wanted to rent a GPU in the first place? To run a benchmark.

When she publishes her results, what do you suppose she’ll put right underneath the graph?

_Run it on Hot Aisle._

I love the idea that somebody reading Priya’s benchmark doesn’t have to believe a word of it. For a buck twenty, a skeptical reader could spend 20 minutes trying her software on the same hardware with a completely different workload.

There’s my dollar. Priya just made another 20 cents.

When I put that link in my reply to Ben, I’m finding Priya a customer. When Priya puts the same link under her benchmark, she’s finding me one.

I’d love to see the people who built Qwen publish the recipe they used to test the model. And if the folks who wrote vLLM think they can run Ben’s tests in under 40 minutes, I’ll happily put their recipe right next to Priya’s.

## Now I’m Ben’s customer

Say a customer emails me about a bug in the Hot Aisle command-line tool. It might take me an hour to get the same error on my machine.

Now suppose I give that same email to Ben’s coding agent. Five minutes later, I’ve got a test that reproduces the bug every time.

I’d happily pay Ben for those five minutes to get the other 55 back.

There’s one catch. My customer sent that email to me. I want to run Ben’s agent on a machine I control so I can use his software without forwarding him the email.

That’s where sovereign inference with verifiable zero data retention comes in.

Our [demo recipes](https://recipes.hotaisle.app/private-inference) let me check that the container running the model has no outside network connection. I’d also want to verify that neither the model server nor Ben’s agent kept a copy of the email.

As far as billing goes, all Ben needs to know is that I owe him for five minutes.

## What’s an afternoon on one GPU worth to me?

Priya needs one GPU for an afternoon. If I’ve rented all 15 of our servers to a couple of big customers for the next three years, I have to turn her away.

You might figure I just lost a few bucks.

But Priya still has a benchmark to run. She’ll rent a GPU somewhere else. And when she publishes her results, that’s where she’ll send people to try her software.

I’d rather rent Priya a GPU for one afternoon and have her spend the next three years sending me customers. If you're in this business, customers are everything and the more you have the better off you are.

More than [500 customers in 52 countries](https://hotaisle.xyz/investors) have rented time on those 15 servers. At the end of the day, I want to make it as easy as possible for the next 500 to do the same.

If you’ve built software you’d like to sell on Hot Aisle, [tell me what it does](https://hotaisle.xyz/contact). I might already know someone who’d pay to use it.

If you’ve got a problem you’d pay someone to solve, tell me about it.

I might already have an email from the developer who solved it.
