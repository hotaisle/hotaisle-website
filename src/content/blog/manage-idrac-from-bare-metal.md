---
title: "Manage iDRAC from a bare-metal Linux host"
slug: "manage-idrac-from-bare-metal"
publish: true
metaTitle: "Use ipmitool and OS-to-iDRAC from bare-metal Linux | Hot Aisle"
metaDescription: "How to inspect a Dell PowerEdge BMC with local ipmitool and reach iDRAC over its internal USB NIC from a bare-metal Linux host."
metaKeywords: "iDRAC, BMC, ipmitool, OS-to-iDRAC pass-through, USB NIC, Redfish, Dell PowerEdge, bare metal"
author: "Jon Stevens"
date: "12/03/2026"
description: "Two ways to manage a Dell PowerEdge BMC from the host OS: local IPMI commands and the internal OS-to-iDRAC network connection."
featured: false
tags: [ "Bare Metal", "How-To", "iDRAC" ]
---

On a dedicated bare-metal server, you can inspect the baseboard management controller (BMC) without leaving Linux. Dell calls its BMC **iDRAC**. There are two useful paths from the host OS: local IPMI through `ipmitool`, and Dell's **OS-to-iDRAC pass-through** over an internal USB network interface. The first handles standard IPMI commands; the second lets the host reach iDRAC services such as HTTPS and Redfish.

The Console screenshots below use simulated data; prices, balances, and hostnames are illustrative. The command examples are for you to run on your own server and do not show output from a live BMC.

This guide is for a **dedicated Dell PowerEdge bare-metal host**. A GPU virtual machine does not have the host's local BMC device or its internal iDRAC NIC. You'll need shell access to the bare-metal OS and `sudo` for local IPMI. The internal NIC path also needs an enabled pass-through link and an iDRAC account.

| From the host OS    | Use it for                                              | What it needs                                                            |
| ------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------ |
| `ipmitool -I open`  | BMC identity, power state, sensors, system event log    | Linux IPMI device and host privileges                                    |
| OS-to-iDRAC USB NIC | iDRAC web UI, Redfish, and other enabled iDRAC services | Pass-through enabled, host-side network configuration, iDRAC credentials |

These are separate interfaces. **Local `ipmitool -I open` does not require the USB NIC or IPMI over LAN.** The [ipmitool project documents the local OpenIPMI system interface](https://github.com/ipmitool/ipmitool), and [Dell documents the iDRAC access interfaces](https://www.dell.com/support/manuals/en-us/poweredge-r470/idrac10_1.20.xx_ug/interfaces-and-protocols-to-access-idrac?guid=guid-f053e3a8-cc8e-4e81-9aee-c3da006256ea&lang=en-us).

## Connect to the bare-metal OS

In the [Hot Aisle Console](https://console.hotaisle.app), open your ready bare-metal machine and copy the SSH command shown on its card. Run that command in your terminal. The address in the screenshot below ends in `.invalid` because it comes from a simulated preview; your machine card contains the real command for your server.

![Simulated Hot Aisle bare-metal machine card showing the host SSH command and Copy button](manage-idrac-from-bare-metal/console-bare-metal-ssh.jpg)

_Simulated Console preview. Copy the SSH command from your own machine card; the price and balance shown here are illustrative._

If SSH is unavailable, **More → Console** opens the server's web console. That is a way to reach the host OS; it is separate from iDRAC's own HTTPS interface.

![Simulated Hot Aisle Server operations menu with the Console link](manage-idrac-from-bare-metal/console-server-operations.jpg)

_Simulated Console preview. The Console link opens the host console, not the iDRAC web UI._

## Inspect the BMC with local ipmitool

On the host, check that `ipmitool` is installed and that Linux exposes an IPMI device:

```bash
command -v ipmitool
ls -l /dev/ipmi0
```

If `ipmitool` is missing, install it using your Linux distribution's package manager. Then start with read-only commands:

```bash
sudo ipmitool -I open mc info
sudo ipmitool -I open chassis power status
sudo ipmitool -I open sdr elist
sudo ipmitool -I open sel elist
```

`mc info` identifies the management controller. `chassis power status` reports whether the host is on. `sdr elist` lists sensor readings, and `sel elist` shows the system event log. Exact sensor names and available records depend on the server and firmware. These commands query the BMC through the local system interface, so they do not need an iDRAC IP address or login.

If you get **“Could not open device at /dev/ipmi0”**, check for the local IPMI drivers with `lsmod | grep ipmi`. On Linux, the relevant modules commonly include `ipmi_si` and `ipmi_devintf`. Dell also notes that a disabled BIOS **In-band Management Interface** can block local `ipmitool`; ask the server operator to check that setting if the device is absent after loading the drivers. See [Dell's in-band IPMI troubleshooting note](https://www.dell.com/support/kbdoc/en-us/000247770/ipmi-ipmi-failures-due-to-bios-in-band-manageability-security-setting).

IPMI also has power-changing commands. A power cycle interrupts workloads and your SSH connection, so check status first and coordinate any power action. The Console's **Server operations** menu provides explicit power controls for bare-metal machines.

## Reach iDRAC over its internal USB NIC

Dell's **OS-to-iDRAC pass-through** presents an internal USB network interface to the host. It is a point-to-point route between that OS and iDRAC; enabling it does not by itself expose iDRAC on the host's public network.

[Dell recommends configuring the Linux USB NIC for DHCP before enabling pass-through](https://www.dell.com/support/manuals/en-us/poweredge-r7715/idrac10_1.30.xx_ug/supported-operating-systems-for-usb-nic?guid=guid-13721206-afdb-4ea7-a62d-3888b52b5190&lang=en-us). If the interface appears only after pass-through is enabled, configure DHCP as soon as it appears. Dell documents how to enable **USB NIC** mode in the [iDRAC9 web interface](https://www.dell.com/support/manuals/en-us/idrac9-lifecycle-controller-v7.x-series/idrac9_7.xx_ug/enabling-or-disabling-os-to-idrac-pass-through-using-web-interface?guid=guid-062477a9-b315-4a59-a591-233fd0f3daa9&lang=en-us) and the [iDRAC10 settings utility](https://www.dell.com/support/manuals/en-us/poweredge-m7725/idrac10_1.30.xx_ug/enable-or-disable-os-to-idrac-pass-through-using-idrac-settings-utility?guid=guid-bae4e3a3-9689-4596-bb80-a5e1e65d25bb&lang=en-us). The menu wording varies by generation; look for **OS to iDRAC Pass-through** and select **USB NIC**. If it is disabled or you cannot access those settings, ask the server operator to enable it.

Then inspect the host interfaces:

```bash
ip -br link
ip -br address
```

The internal interface may have a name such as `usb0` or `enx…`. Read the **iDRAC USB NIC IP address** from the iDRAC pass-through settings and verify the route from Linux. `169.254.1.1` is a common Dell default on newer systems, but do not assume it is your server's address:

```bash
IDRAC_USB_IP=169.254.1.1  # Example only; use the address configured on your iDRAC
ip route get "$IDRAC_USB_IP"
```

The route should select the internal USB NIC. If it selects another interface, fix the host-side USB NIC configuration before trying to reach iDRAC. This connection uses the **iDRAC account**, which is distinct from your Linux login.

Once the internal link works, software on the host can use iDRAC's HTTPS services. For example, this read-only [Redfish manager request](https://www.dell.com/en-us/infohub/articles/server-configuration-profiles-reference-guide) keeps TLS certificate validation on. Replace the example values with the address, certificate name, CA file, and iDRAC username for your server:

```bash
IDRAC_USB_IP=169.254.1.1
IDRAC_TLS_NAME=idrac.example.com
IDRAC_CA=/path/to/idrac-ca.pem
IDRAC_USER=your-idrac-user

curl --fail --silent --show-error \
  --user "$IDRAC_USER" \
  --resolve "$IDRAC_TLS_NAME:443:$IDRAC_USB_IP" \
  --cacert "$IDRAC_CA" \
  "https://$IDRAC_TLS_NAME/redfish/v1/Managers/iDRAC.Embedded.1/"
```

`curl` prompts for the password when `--user` has only a username, so the password is not placed in the command line. The certificate must be trusted by the host and valid for `IDRAC_TLS_NAME`; `--resolve` directs that name to the internal USB NIC address. Dell's default self-signed certificate may need to be replaced or trusted before this request succeeds. See the [curl option reference](https://curl.se/docs/manpage.html) for `--user`, `--resolve`, and `--cacert`.

The internal link can also serve the iDRAC web UI and other enabled management protocols. Keep iDRAC credentials private and avoid enabling IPMI over LAN just to run local `ipmitool`; [Dell recommends leaving unused management interfaces disabled](https://www.dell.com/support/manuals/en-us/idrac9-lifecycle-controller-v7.x-series/idrac9_scg_tta/ipmi-security-best-practices?guid=guid-5d99c30c-294f-4f03-b584-596b43d79089&lang=en-us).

If a Redfish request times out, recheck pass-through, DHCP, the configured iDRAC USB NIC address, and the route. A certificate error means the TLS name or trust setup needs attention. An HTTP 401 means the iDRAC credentials or permissions need checking. In every case, local `ipmitool -I open` remains an independent first diagnostic path while the host OS is running.
