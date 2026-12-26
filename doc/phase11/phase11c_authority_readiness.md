# Phase 11C authority readiness and activation matrix

Scope is the [29-record offline directory](../phase9/authority_directory_draft.json) and its [Phase 11A evidence register](phase11a_directory_review.md). Prior verification in the draft refers to the documented service remit and earlier routing behavior. Phase 11C assesses the separate general-routing standard. The record IDs, emails, routing metadata and activation flags are untouched.

**Ready for reviewed general routing: 0 of 29.** Consider Sepang first once the geographic and asset evidence below is approved. Keep MBPP as a separate later candidate. Preserve previously tested restricted-pilot and legacy behavior. The other 18 Phase 9 entries were last documented as inactive in their public profiles after pilot rollback. Phase 11C did not make a fresh cloud inventory. The ten Phase 11A proposals remain inactive in the offline draft and outside this rollout.

## Existing five-authority pilot

| ID and organization | Recorded live evidence | General classification and release evidence required |
| --- | --- | --- |
| `sepang` · Majlis Perbandaran Sepang | Android matched a Cyberjaya municipal streetlight under the restricted pilot. | **Requires geographic boundary verification.** First conditional candidate. Obtain a licensed, effective council operating polygon or smaller authoritative service polygon and separately confirm which streetlights MPSepang owns or maintains. Its published complaint remit supports streetlight intake. It cannot identify the owner of a specific pole. [MPSepang service commitments](https://www.mpsepang.gov.my/jabatan-mpsepang/), [engineering](https://www.mpsepang.gov.my/jabatan-kejuruteraan/) |
| `mbpp` · Majlis Bandaraya Pulau Pinang | Android matched a Jelutong municipal streetlight and then waste collection after switching category. | **Requires geographic boundary verification.** Treat the island and mainland as distinct. Require licensed effective island/operating boundaries and asset or collection responsibility for the one service being considered. MBPP's engineering and lighting evidence supports a service remit. Confirm the exact service area first. [State planning remit](https://jpbd.penang.gov.my/index.php/en/component/content/article/219-kebenaran-merancang?Itemid=&layout=edit), [MBPP engineering](https://www.mbpp.gov.my/ms/perkhidmatan/jabatan/jabatan-kejuruteraan), [streetlight form](https://www.mbpp.gov.my/images/sumber/kejuruteraan/Borang_Permohonan_Lampu_Jalan_MBPP_latest.pdf#page=1) |
| `tnb` · Tenaga Nasional Berhad | Android showed the electricity-supply option and did not use the municipal streetlight choice for supply. | **Requires provider or asset ownership confirmation.** Require positive supplier confirmation for supply and positive TNB responsibility for streetlights. TNB describes lighting equipment supplied by TNB or third parties such as councils/JKR. An electricity-region polygon cannot classify a pole or guarantee a property's supplier. [TNB CareLine](https://www.tnb.com.my/contact-us/customer-care/billing-enquiries), [streetlight connection guidance](https://www.tnb.com.my/assets/files/TNB_Connection_Charges_Book_2025_ENG.pdf#page=23) |
| `unifi` · Unifi (Telekom Malaysia) | Android prompted for provider and offered Unifi only after the Citizen confirmed the subscription. | **Requires provider or asset ownership confirmation.** Preserve explicit subscriber confirmation. Unifi's own coverage enquiry checks an address. Availability, an address and a subscription answer different questions. No licensed app-shareable service footprint was verified. [Unifi availability](https://unifi.com.my/fibre-broadband), [account support](https://unifi.com.my/myunifi) |
| `sada` · Syarikat Air Darul Aman | Android offered SADA after moving from a Penang no-match to a Kedah location. | **Requires provider or asset ownership confirmation.** Regional offices and the outage channel establish an operator remit. Require a licensed supply-zone release and premise/operator confirmation before general approval. An address in Kedah alone is insufficient. [SADA complaint channel](https://www.sada.com.my/aduan), [regional offices](https://www.sada.com.my/pejabatwilayah) |

[Phase 9G-B restricted live evidence](../phase9/phase9gb_checkpoint.md) · [Phase 11C source and licensing register](phase11c_geographic_sources.md)

## Other 24 records

Each classification below gives the principal gate. All primary authorities must also pass recipient evidence, approved service scope and the applicable geographic validation before general routing.

| ID and organization | Classification | Individual determining condition |
| --- | --- | --- |
| `jkr` · Jabatan Kerja Raya Malaysia | Requires provider or asset ownership confirmation | Verify the segment and its maintaining JKR unit. Hold state and concession roads where ownership is unclear. |
| `jps` · Jabatan Pengairan dan Saliran Malaysia | Requires provider or asset ownership confirmation | Distinguish a JPS-managed river or drain from council-managed local drainage using the responsible asset or catchment information. |
| `iwk` · Indah Water Konsortium | Partial coverage only | Confirm operator and connection/service coverage at the premise. Partial area entries cannot produce a confirmed recipient. |
| `swcorp` · Perbadanan Pengurusan Sisa Pepejal dan Pembersihan Awam | Escalation destination only | Retain the earlier Act 672 scope and the prerequisite for escalation. This implementation admits primary recipients in general mode. |
| `cfm` · Communications and Multimedia Consumer Forum of Malaysia | Escalation destination only | Use only for the existing escalation purpose after provider handling as applicable. Preserve separation from ordinary internet outages. |
| `ranhill-saj` · Ranhill SAJ | Requires provider or asset ownership confirmation | Confirm the Johor premise belongs to the operator's network. |
| `pbapp` · Perbadanan Bekalan Air Pulau Pinang | Requires provider or asset ownership confirmation | Confirm the Penang premise/network and reuse rights for any relevant water geography. |
| `aksb` · Air Kelantan | Requires provider or asset ownership confirmation | Check the Kelantan premise and actual network responsibility. |
| `satu` · Syarikat Air Terengganu | Requires provider or asset ownership confirmation | Verify the premise's supply area within Terengganu. |
| `paip` · Pengurusan Air Pahang | Requires provider or asset ownership confirmation | Verify the premise's supply area within Pahang. |
| `lap` · Lembaga Air Perak | Requires provider or asset ownership confirmation | Verify the premise's supply area within Perak. |
| `samb` · Syarikat Air Melaka | Requires provider or asset ownership confirmation | Verify the premise's supply area within Melaka. |
| `mdkp` · Majlis Daerah Kuala Pilah | Requires geographic boundary verification | Obtain current operative council/facility boundaries and evidence that the council manages the selected public facility. |
| `kdebwm` · KDEB Waste Management | Requires provider or asset ownership confirmation | Verify the assigned MPKS collection service or concession boundary. Selangor-wide eligibility is unsupported. |
| `mbas` · Majlis Bandaraya Alor Setar | Partial coverage only | Asset-specific streetlight evidence. No reusable operational polygon established. |
| `mbsp` · Majlis Bandaraya Seberang Perai | Partial coverage only | Mainland remit is documented. Current council/service geometry and asset ownership remain unverified. |
| `mpm-manjung` · Majlis Perbandaran Manjung | Partial coverage only | Town/district wording does not resolve individual road, drain or facility ownership. |
| `mbpj` · Majlis Bandaraya Petaling Jaya | Partial coverage only | Distinguish Petaling Jaya from other councils in Petaling district, and verify maintenance or collection contracts. |
| `mbs` · Majlis Bandaraya Seremban | Partial coverage only | Determine MBS limits and separate council assets from other networks. |
| `mbmb` · Majlis Bandaraya Melaka Bersejarah | Partial coverage only | Establish MBMB road and drainage ownership without assuming state or district equivalence. |
| `mpku` · Majlis Perbandaran Kulai | Partial coverage only | Limit to council facilities. Refresh the archived complaint mailbox evidence before any activation. |
| `mbk-kuantan` · Majlis Bandaraya Kuantan | Partial coverage only | Determine municipal road ownership from authoritative segment evidence. |
| `mdt-tumpat` · Majlis Daerah Tumpat | Ineligible for activation | Geographic coverage is partial and the intake procedure requests personal identifiers. Hold until there is an approved, privacy-compatible intake path. |
| `dbkl` · Dewan Bandaraya Kuala Lumpur | Partial coverage only | Require current operational geometry and confirmation of road/facility responsibilities. Greater Kuala Lumpur is not a DBKL jurisdiction. |

## Individual approval table for the ten proposed imports

Each proposed operation would create a new **inactive** private/public pair and one audit after separate approval. An import does not approve an authority for routing. No import is necessary for the initial Sepang-only plan. Keep current evidence and organizational contact details private in Firestore where required. The published complaint addresses below are already in the offline evidence register.

| Stable ID | Published complaint address | Official coverage/service evidence | Decision required |
| --- | --- | --- | --- |
| `mbas` | `aduan@mbas.gov.my` | Council maintenance of specified Alor Setar streetlights. [Work notice](https://pbt.kedah.gov.my/index.php/2026/07/02/kerja-kerja-penyelenggaraan-lampu-jalan-dan-yang-berkaitan-dengannya-di-hadapan-sekolah-menengah-kebangsaan-sri-ampang-majlis-bandaraya-alor-setar-tarikh-iklan-07-07-2026-13-07-2026/) | Consider inactive entry individually. Require authoritative boundary and pole owner for activation. |
| `mbsp` | `aduan@mbsp.gov.my` | Mainland council lighting and facility remit. [Engineering](https://mbsp.gov.my/index.php/ms/fungsi-majlis/jabatan-kejuruteraan) | Consider inactive entry individually. No island coverage. Require licensed mainland scope and asset evidence. |
| `mpm-manjung` | `aduan@mpm.gov.my` | Roads, drains and facilities identified in council complaint form. [Complaint form](https://www.mpm.gov.my/wp-content/uploads/2023/05/Borang-Aduan-Awam.pdf#page=1) | Consider inactive entry individually. Verify operating scope and asset ownership. |
| `mbpj` | `aduan@mbpj.gov.my` | Council roads, local drains and waste under Petaling Jaya remit. [Complaint records](https://www.mbpj.gov.my/sites/default/files/kapengurusanaduanawam13julai.pdf#page=3) | Consider inactive entry individually. Separate neighbouring councils and contracted collection areas. |
| `mbs` | `aduan@mbs.gov.my` | Council streetlights, roads, drainage and public facilities. [Council FAQ](https://www.mbs.gov.my/ms/soalan-lazim) | Consider inactive entry individually. Confirm boundary and assets separately. |
| `mbmb` | `aduan@mbmb.gov.my` | Council roads and urban drainage. [Engineering directory](https://www.mbmb.gov.my/en/directory/jabatan-kejuruteraan) | Consider inactive entry individually. Confirm road and drainage owners. |
| `mpku` | `aduan.mpku@johor.gov.my` | Council public facilities within Kulai municipal remit. [Engineering report](https://mpku.gov.my/storage/app/uploads/public/695/5d0/2a6/6955d02a681fa101989686.pdf#page=103) | Reconfirm the older published complaint inbox against current intake guidance before releasing the inactive payload. |
| `mbk-kuantan` | `aduan@mbk.gov.my` | Municipal-road engineering scope. [Divisions](https://mbk.gov.my/portal/info-jabatan-bahagian-mbk/) | Consider inactive entry individually. Validate municipal ownership of the selected segment. |
| `mdt-tumpat` | `mdtumpat@kelantan.gov.my` | Municipal roads and drains. [Council functions](https://mdtumpat.kelantan.gov.my/index.php?catid=110&id=260%3Aakta&view=article) | Defer intake approval until privacy review addresses the published identity/contact requirements. Keep the row offline and inactive. |
| `dbkl` | `callcentre@dbkl.gov.my` | Kuala Lumpur council roads and facilities. [DBKL annual report](https://www.dbkl.gov.my/files/laporan-tahunan-dbkl-2023_final.pdf#page=394) | Consider inactive entry individually. Verify DBKL asset ownership and licensed territory scope. |

The existing import callable allowlist covers the original reviewed IDs. Any new ID needs a separately reviewed allowlist and exact payload change, current private/public/audit collision checks, and post-import verification against the approved pair. No new IDs or enrichments are part of Phase 11C.
