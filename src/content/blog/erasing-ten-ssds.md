---
title: "Linux sees nine disks. We have to erase ten."
slug: "erasing-ten-ssds"
publish: true
metaTitle: "How Hot Aisle erases ten SSDs on a bare-metal GPU server"
metaDescription: "Inside a Dell PowerEdge XE9680, eight NVMe drives and a mirrored boot disk need two different erase paths. We tested the boot path with a 64 KiB canary."
metaKeywords: "Hot Aisle, bare metal, cryptographic erase, NVMe Sanitize, Dell BOSS-N1, PowerEdge XE9680, Ubuntu 26.04"
author: "Hot Aisle"
date: "12/23/2026"
description: "We wrote 64 KiB to the boot disk of a GPU server, erased both drives behind it, and went looking for those bytes before Ubuntu could overwrite them."
coverImage: "./erasing-ten-ssds/header.png"
featured: false
tags: [ "Engineering", "Security", "GPU" ]
---

# Linux sees nine disks. We have to erase ten.

We took one of our [Dell PowerEdge XE9680s](https://hotaisle.xyz/compute) out of the rental pool and wrote a unique 64 KiB pattern to its boot disk. We call that pattern a canary. Then we erased the two SSDs behind the disk, put the mirror back together and went looking for the canary.

We were testing the software we built to erase a bare-metal GPU server between customers. The trick was knowing when to look. If we installed Ubuntu first, we might overwrite the evidence.

## Where did the tenth disk go?

When you [rent a bare-metal server](https://console.hotaisle.app) from Hot Aisle, you get eight AMD Instinct MI300X GPUs and 122.88 TB of local storage. That’s eight 15.36 TB NVMe SSDs. Linux can talk to each of them directly.

Ubuntu lives on a separate pair of 480 GB M.2 SSDs. A [Dell BOSS-N1 controller](https://www.dell.com/en-us/infohub/articles/dell-poweredge-boot-optimized-storage-solution-boss-n1) mirrors writes to both drives and presents them to Linux as one RAID 1 volume.

Say you save every model checkpoint to a data drive. Your training script might still be in `~/train.py` and the command you used to run it in `~/.bash_history`. On our default layout, both files live on the boot volume. That puts a copy on each M.2.

![Linux sees eight data disks and one boot volume. The eight NVMe SSDs accept Sanitize directly. The BOSS-N1 mirror hides two M.2 SSDs that we erase through iDRAC.](erasing-ten-ssds/storage-layout.png)

## What an SSD means by “empty”

Our previous installer overwrote partition information and used [`blkdiscard`](https://man7.org/linux/man-pages/man8/blkdiscard.8.html) to tell the SSD which logical blocks it could reclaim. You may know this operation as TRIM. The drive can return zeros when Linux reads those addresses even if the old contents still exist in flash.

The SSDs in these servers encrypt data as they write it to flash. Each drive holds its own media encryption key. A [cryptographic erase](https://csrc.nist.gov/glossary/term/cryptographic_erase) destroys that key and generates a new one. Even if an old page sticks around in flash, the drive no longer has the key to decrypt it.

We wanted that protection on all ten drives when a customer releases a machine. The two smallest drives gave us the most trouble.

## Erasing both sides of the mirror

On our XE9680s, Linux can write to the boot volume, but it can’t issue a cryptographic erase to the individual drives behind it. So we start with the server shut down and talk to iDRAC, Dell’s management controller, over its Redfish API.

Our provisioning software, hotOS, checks the server’s service tag, identifies the BOSS-N1 controller and verifies that both M.2 drives support cryptographic erase. It then sends [`ControllerDrivesDecommission`](https://www.dell.com/support/manuals/en-us/servers-solution-resources/ws-p-sekm-pe-dg/crypto-erase-supported-drives-in-a-single-operation?guid=guid-59b25599-344d-41c0-a727-34643b23573f&lang=en-us) to that controller. Dell’s Lifecycle Controller removes the virtual disk and runs the erase on both drives.

Once the Redfish task and the Dell job both report success, we ask iDRAC for fresh storage inventory. We expect zero virtual disks and the same two physical drives, each reporting `Ready` with zero bytes in use. After a power cycle, we import the server configuration profile to recreate the mirror and check that both drives are online with full redundancy.

Our new imager still uses `blkdiscard` to prepare the fresh mirror for Ubuntu. For the canary test, we booted the imager over the network and read the raw volume **before the imager issued a single discard or wrote a new partition table**.

```text
LBA0_4096_NONZERO_BYTES=0
CANARY_2650152_NONZERO_BYTES=0
```

The first 4 KiB and the region where we’d written the canary both read back as zeros. The canary was already gone when the imager took over.

So why bother with the test if TRIM can also give us zeros? It ruled out our own installer as the reason those bytes disappeared. A raw read tells us what the host can see through the controller. It can’t independently confirm that each SSD destroyed its old key.

## What if you just want to reinstall Ubuntu?

When you reinstall Ubuntu on a machine you’re keeping, we always erase the boot mirror. Whether we wipe the eight data drives depends on the server’s `wipe_data_disks` setting.

We tested that distinction on the same XE9680 with `wipe_data_disks=false`. We installed a stock Ubuntu 26.04 cloud image and booted it successfully, leaving all eight data drives intact.

**When you release the server, hotOS always enables data-drive erasure.**

The imager sends each data drive an [NVMe Sanitize](https://manpages.ubuntu.com/manpages/resolute/man1/nvme-sanitize.1.html) command with `--sanact=4`, the cryptographic erase action. It polls each controller’s sanitize log for completion and checks that each drive presents its full capacity in a single namespace with 4 KiB sectors.

While those drives are busy, the imager writes Ubuntu to the new boot mirror. Both operations have to succeed before the imager can finish configuring the machine.

## One Ubuntu image for VMs and bare metal

We used to run Ubuntu’s Subiquity installer on every bare-metal server, download ROCm and Docker, and compile the AMD GPU kernel module on the machine. A package mirror outage or a failed driver build could leave us with a clean server and no working OS.

We moved that work into the image build we already use for virtual machines. Our build tool, `vmkit`, produces one Ubuntu 26.04 `.qcow2` image for both. We reduced the template’s virtual disk from 12 TiB to 80 GiB so it fits on the 480 GB boot mirror.

Before we accept a build, we check that the newest installed kernel has its AMDGPU module. We also check what we’ve left out. The template must have an empty `/etc/machine-id` and no SSH host keys so each machine gets its own identity.

![The same Ubuntu 26.04 image supplies a whole disk for a VM with NVMe passthrough and the ext4 root partition for a bare-metal server with its own bootloader.](erasing-ten-ssds/ubuntu-image.png)

For a VM with a dedicated NVMe drive, we write the whole disk image to that drive. On first boot, `cloud-init` grows the root filesystem to use the available space.

On bare metal, iPXE loads a stock Ubuntu kernel and a small `initramfs` containing our imager. Using HTTP range requests, the imager reads the partition table without downloading the whole image into RAM. It creates a fresh partition layout on the mirror and streams just the ext4 root partition into place with `qemu-img convert`. That lets us use the same Ubuntu filesystem even when the template and the mirror have different logical sector sizes.

The imager grows the filesystem, installs GRUB and supplies the machine’s network settings to `cloud-init`. On first boot, the server syncs SSH keys and configures the firewall for its 400 Gb/s cluster interfaces before reporting `installed`.

## What happens if one drive fails?

Suppose the imager finishes writing the root filesystem and seven data drives report success. The eighth reports an erase failure.

The imager stops before it installs GRUB. We record the failure in NetBox against a unique job ID, so a delayed success message from an earlier install can’t advance this one. If the server comes back through iPXE, the boot script powers it off. If that fails, the script stays in a loop to keep the machine from booting a local disk.

Even if every byte of Ubuntu made it onto the mirror, that one data drive keeps the whole eight-GPU server out of the rental pool.

And that’s just what happens when you give the machine back.

## We’re the experts you’d bring in

At Hot Aisle, we don’t outsource the expertise it takes to run a GPU cloud. We know the entire infrastructure stack, from the firmware on the boot controller to the API you use to rent a GPU.

For the other GPU clouds building their own version of hotOS, here’s a free test case. Have the eighth data drive report an erase failure. Then replay the previous job’s `installed` message.

If the server goes back up for rent, congratulations on the dashboard.

If you’re counting on AI to replace that expertise, remember who else gets to use it. The people who knew to look for the tenth drive are all in on AI, too.

Good luck competing with us. You’re better off [investing in us](https://hotaisle.xyz/investors).
