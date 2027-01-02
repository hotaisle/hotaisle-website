---
title: "I want to talk my own private AI model into existence"
slug: "hot-aisle-recipes"
publish: true
metaTitle: "Hot Aisle Recipes: Run a private AI model you control"
metaDescription: "Ask an agent to start your own copy of Qwen, verify it can’t reach the internet, run your code alongside it and delete the VM when you’re done."
metaKeywords: "Hot Aisle Recipes, private inference, AMD MI300X, AI agents, Qwen3 Coder, vLLM, inference benchmarks"
author: "Jon Stevens"
date: "01/01/2027"
description: "I want to ask for my own copy of Qwen in a chat. I want to decide who can use it, what it can connect to and when it goes away."
featured: false
tags: [ "Thoughts", "Open Source", "Inference", "Agents" ]
---

I get a lot of emails at Hot Aisle that start with a link to a model on Hugging Face and end with some variation of “Can I run this on your hardware? How fast will it go? What’s it going to cost me?”

I like getting those emails. I’d just rather you didn’t have to wait for me to answer them.

When I sit down to write software, I’m the guy with the Hugging Face link. For years I’ve wanted to paste that link into a chat and ask my coding agent those same three questions. If I like the answers, I want it to fire up my own private copy of the model.

Say I want a second opinion from Qwen, one of Alibaba’s open models. Here’s what I’d type in the same chat window I used to write the code:

> Can you start a private copy of Qwen at Hot Aisle to review my pull request for less than two bucks? Keep Qwen off the internet. Ask me before you spend anything.

I sell GPU time for a living and I didn’t even ask for a GPU.

We rent an AMD Instinct MI300X for [about a nickel a minute](/pricing). My two bucks buy me about 40 minutes. Can my agent get Qwen running and finish the review in that time? How’s it going to keep my code private?

Those are the questions I want answered before I say “Go ahead.” And once Qwen’s running, I want to be able to log in, check the agent’s work and change any setting I damn well please.

Today, we’ve built a good chunk of that with [Hot Aisle Recipes](https://recipes.hotaisle.app/). Look up a model to see how many GPUs it needs, what they cost and, if we’ve tested it, how fast it ran. You get the commands to run it yourself and a prompt to hand your agent.

## Why run my own copy of Qwen?

I could use [OpenRouter](https://openrouter.ai/docs/guides/routing/provider-selection) or any one of the bazillion companies selling tokens. OpenRouter’s a great service. I can try half a dozen models on the same piece of code and pay for the text I send and receive.

But say Qwen finds a bug in my software and writes a test to prove it. I’d kind of like to know if the test fails. Where’s my agent going to run it?

I could run the test in [OpenRouter’s hosted shell](https://openrouter.ai/docs/guides/features/server-tools/shell), a sandbox with internet access turned off by default. But the shell [only works on the global endpoint](https://openrouter.ai/docs/guides/features/in-region-routing), so I don’t get to choose where my code runs.

For all I know, some guy I’ve never met has a sandbox running right next to mine on the same server. What’s keeping his agent out of mine?

In December, [CodeAnt AI](https://codeant.ai/security-research/syncjack-daytona-sysbox-container-escape) described how two bugs gave its researchers administrative access to servers at Daytona, a different sandbox provider. One server had more than 100 customers on it. [Act Security](https://act.security/resources/roguemount-daytona-sysbox-vulnerability) found a third bug that let researchers write files on the host. All three have been fixed.

I think Amazon got it right when it [launched EC2 in 2006](https://aws.amazon.com/blogs/aws/amazon_ec2_beta/). Give me a virtual machine (VM) and let me run whatever I want on it. I’m happy to run Qwen in a container, but I don’t want my sandbox and the other guy’s sharing the same Linux kernel. At Hot Aisle, we each get a VM with its own kernel. If his agent breaks out of its container, it’s still inside _his_ VM.

I get an entire MI300X for Qwen and dedicated CPU cores to run my agent and my tests. The agent can show Qwen exactly what failed without sending my code to a third party. I decide who can log in and what they can access.

[Renting you the computer behind the endpoint](/blog/from-time-sharing-to-spot-compute) is a whole different business from selling tokens. It happens to be the one we’re in.

## Getting Qwen running

Of course, I’ve just handed you a Linux machine. You asked me for Qwen.

When [Melissa Palmer got Qwen3 Coder working with OpenCode](/blog/opencode-vllm-hotaisle), she had to tell vLLM, the inference engine, how to recognize a request to run a command. Get that setting wrong and instead of running your tests, OpenCode might just print the command.

Melissa figured that out once. Why the hell should you have to figure it out again?

We tested hundreds of configurations on our GPUs and published the settings and results in Recipes. You can pick apart [the command we used to benchmark Qwen](https://recipes.hotaisle.app/models/qwen3-coder-30b-a3b-instruct/1/vllm/vllm-qwen-qwen3-coder-30b-a3b-instruct-bf16_generic?open=commands) or get an answer without ever knowing what an inference engine is. For my code review, I’m using a different setup that keeps Qwen offline.

So how far do my two bucks get me? If I start the [private Qwen3 Coder demo](https://recipes.hotaisle.app/private-inference/qwen3-coder) and delete the VM 30 minutes later, I’ve spent about $1.50 at $2.99 an hour, setup included. The minimum one-time credit purchase is $20. The rest stays in my account.

![The Qwen3 Coder demo estimates $1.50 for 30 minutes on one MI300X and provides a setup prompt for a coding agent.](hot-aisle-recipes/agent-light.png "theme-light") ![The Qwen3 Coder demo estimates $1.50 for 30 minutes on one MI300X and provides a setup prompt for a coding agent.](hot-aisle-recipes/agent-dark.png "theme-dark")

Once I’ve [added my SSH public key](/quick-start), I click **Copy prompt** and paste it into a chat with an agent on my laptop. It uses the [Hot Aisle CLI](https://github.com/hotaisle/hotaisle-cli) to check availability, the hourly rate and the minimum charge, then asks before renting the VM.

The agent connects over SSH and asks Qwen to find the bug in this function, suggest a fix and write two tests:

```ts
const average = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
```

An empty list gives you zero divided by zero, or `NaN`. Would you return zero instead? If I’m averaging GPU utilization, there’s a big difference between “the GPU sat idle all night” and “we didn’t get any readings.”

That’s where the demo stops. Qwen only listens for requests from inside its container. To review my whole pull request and run the tests, I’d put a coding agent and a copy of my branch inside that same offline container.

## Who else gets to read my code?

In [my last post](/blog/a-marketplace-in-my-inbox), I wanted an agent to turn a customer’s bug report into a failing test. My customer sent that email to me. Who gave me permission to forward it to an inference provider?

Even a stack trace can contain customer data. [Wiz found chat histories and secret keys](https://www.wiz.io/blog/wiz-research-uncovers-exposed-deepseek-database-leak) in a publicly accessible DeepSeek database. [Dragos researchers](https://www.dragos.com/blog/ai-supply-chain-security-canary-tokens) saw attempts to use credentials they’d planted in test prompts.

OpenRouter [tests its providers](https://openrouter.ai/blog/announcements/securing-the-inference-supply-chain/) and requires a quarterly independent audit or a security assessment for Verified Zero Data Retention. That’s a hell of a lot better than taking somebody’s word for it.

But what changed since the last audit? [That’s my gripe with SOC 2](/blog/soc2-is-broken), and we’ve been through a Type 2 audit ourselves. Say the report covers everything through Friday. On Monday a developer changes how they log errors and accidentally logs the entire prompt. The report’s still accurate. My customer’s email is still in a log file.

Even if nobody saves it, who can read it? On supported models, OpenRouter can [encrypt requests to a trusted execution environment](https://openrouter.ai/blog/announcements/tee-encrypted-inference/) so the inference provider can’t read them. OpenRouter still sees the text before it encrypts it.

Now, if my answer is “trust me, bro, I run a GPU company,” I haven’t done you much good either.

Here’s what you can [check for yourself](https://recipes.hotaisle.app/private-inference/qwen3-coder#manual). The demo VM downloads Qwen, then starts it in a container with no route to the internet. I log in over SSH and type `sudo hotaisle-demo chat`. That runs the chat program inside the container. My questions never have to go through the agent on my laptop.

I still need to restrict network access for any agent I install. And you’re still trusting Hot Aisle to run the physical server and keep your VM isolated.

Watching AI-assisted hacking take off toward the end of 2026, I kept thinking about that pull request. I’m asking an agent to find bugs in my software. What makes me think I’m the only one asking?

We see people probing our defenses at Hot Aisle all day long. I think one of the big stories of 2027 will be how companies find and fix holes in their systems before somebody else’s agent figures out how to exploit them.

Keeping your code and data private is why we’ve been so damn picky about security since day one. We run Daybreak on our codebase and work regularly with a white hat penetration tester. You can [read what we found and fixed in Hot Aisle Console](https://github.com/hotaisle/hotaisle-console/tree/main/docs/security-audit-2026-11-10). Do I think we’ve caught everything? Heck no. That’s why we keep looking.

## How many minutes do I need?

For one little function, buying tokens would almost certainly be cheaper. While I’m reading Qwen’s answer, a token provider can use the GPU to answer somebody else’s question. If I take ten minutes to read it on my own GPU, I’ve just paid Hot Aisle 50 cents to sit there and read.

But what if I’ve got 64 functions to check for the same bug? I can send them all at once.

We [measured Qwen3 Coder on one MI300X in a bare-metal server](https://recipes.hotaisle.app/models/qwen3-coder-30b-a3b-instruct/1/vllm/vllm-qwen-qwen3-coder-30b-a3b-instruct-bf16_generic?tab=history). To make a fair comparison, we used fixed-size requests rather than actual code reviews. Each took 512 tokens in and generated 128.

![Qwen3 Coder produced 205.48 output tokens per second with one request and 2,865.41 across 64 requests. At $2.99 an hour, that works out to $4.04 and $0.29 per million output tokens.](hot-aisle-recipes/throughput-light.png "theme-light") ![Qwen3 Coder produced 205.48 output tokens per second with one request and 2,865.41 across 64 requests. At $2.99 an hour, that works out to $4.04 and $0.29 per million output tokens.](hot-aisle-recipes/throughput-dark.png "theme-dark")

At those speeds, 64 requests take about 40 seconds one at a time or just under three seconds together. Same 8,192 output tokens. Same bill if I pay by the token.

You might point out that Hot Aisle bills by the minute, so I’m going to charge you a nickel either way.

You’re right. What are you going to do with the other 57 seconds?

A million output tokens would take about 81 minutes sending one request at a time or under six minutes sending 64 at once. At our one-GPU VM rate, that’s **$4.04 versus 29 cents**. That assumes I can sustain those bare-metal speeds and leaves out setup and idle time.

That’s why I’d rather pay for compute time. If I figure out how to run Qwen twice as fast, I get to keep the savings.

We [open sourced Recipes](https://github.com/hotaisle/hotaisle-recipes) because I’m pretty sure somebody reading this already has. [Show us how you did it](https://recipes.hotaisle.app/AGENTS.md).

## What do I want for my two bucks?

A fix I can read, a test I can run and, if I was quick about it, some spare change.

Once I’ve saved the patch and tests on my laptop, I can tell my agent to delete the VM. That starts the wipe. On dedicated NVMe drives, we destroy the encryption key and verify the erase before reusing the drive. I get to keep the test that reproduces the bug without leaving a copy of my customer’s email behind.

I want to talk my own private copy of Qwen into existence and, when I’m done, talk it right back out of existence. In between, I decide how it runs, who gets to use it and what happens to my data.

If you’d like to try it yourself, [open a Hot Aisle account](/quick-start) and [let Qwen take a crack at that little TypeScript function](https://recipes.hotaisle.app/private-inference/qwen3-coder). If you can’t find the model you want in [Recipes](https://recipes.hotaisle.app/), [send me that Hugging Face link](/contact).

We’re proud to say we added 71 new paying customers at Hot Aisle in December. You can talk a model into existence, but we still have to buy the GPU long before you type “Go ahead.” That’s why we’re looking for a lead investor to help us put more AMD GPUs (and AMD CPUs!) where our customers need them. If you’re interested in [investing in Hot Aisle](/investors#investor-inquiry), let’s talk.
