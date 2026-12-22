-- migrate:up
CREATE TYPE rule_kind AS ENUM ('prohibition','duty','power');
CREATE TABLE rule_documents (key text PRIMARY KEY, title text NOT NULL, text_as_on text NOT NULL, url text NOT NULL, file text NOT NULL);
CREATE TABLE rules (
  key text PRIMARY KEY,
  document text NOT NULL REFERENCES rule_documents,
  section text NOT NULL,
  kind rule_kind NOT NULL,
  summary text NOT NULL,
  text text NOT NULL,
  pdf_page integer NOT NULL,
  note text,
  checked boolean NOT NULL DEFAULT false
);
CREATE TABLE rule_complaint_types (rule text REFERENCES rules, type complaint_type_code REFERENCES complaint_types, PRIMARY KEY (rule, type));
INSERT INTO rule_documents VALUES ($r$mmc$r$, $r$Mumbai Municipal Corporation Act, 1888$r$, $r$12 November 2020$r$, $r$https://cdnbbsr.s3waas.gov.in/s36a4cbdaedcbda0fa8ddc7ea32073c475/uploads/2025/02/202502071053877435.pdf$r$, $r$source_of_truth/laws/pdf/mmc_act_1888.pdf$r$);
INSERT INTO rule_documents VALUES ($r$mrtp$r$, $r$Maharashtra Regional and Town Planning Act, 1966$r$, $r$31 July 2011$r$, $r$https://cdnbbsr.s3waas.gov.in/s36a4cbdaedcbda0fa8ddc7ea32073c475/uploads/2025/02/20250210443291065.pdf$r$, $r$source_of_truth/laws/pdf/mrtp_act_1966.pdf$r$);
INSERT INTO rule_documents VALUES ($r$trees$r$, $r$Maharashtra (Urban Areas) Protection and Preservation of Trees Act, 1975$r$, $r$22 April 2013$r$, $r$https://cdnbbsr.s3waas.gov.in/s36a4cbdaedcbda0fa8ddc7ea32073c475/uploads/2025/02/202502101225857843.pdf$r$, $r$source_of_truth/laws/pdf/trees_act_1975.pdf$r$);
INSERT INTO rule_documents VALUES ($r$defacement$r$, $r$Maharashtra Prevention of Defacement of Property Act, 1995$r$, $r$7 May 2013$r$, $r$https://cdnbbsr.s3waas.gov.in/s36a4cbdaedcbda0fa8ddc7ea32073c475/uploads/2025/02/202502101007226294.pdf$r$, $r$source_of_truth/laws/pdf/defacement_act_1995.pdf$r$);
INSERT INTO rule_documents VALUES ($r$vendors$r$, $r$Street Vendors (Protection of Livelihood and Regulation of Street Vending) Act, 2014$r$, $r$as enacted, 2014$r$, $r$https://prsindia.org/files/bills_acts/bills_parliament/2012/Street_Vendors__Act,_2014.pdf$r$, $r$source_of_truth/laws/pdf/street_vendors_act_2014.pdf$r$);
INSERT INTO rule_documents VALUES ($r$cleanliness$r$, $r$Greater Mumbai Cleanliness and Sanitation Bye-laws, 2006$r$, $r$2006$r$, $r$https://portal.mcgm.gov.in/irj/go/km/docs/documents/MCGM%20Department%20List/Solid%20Waste%20Management/Docs/Bye%20laws/02%20Greater%20Mumbai%20Cleanliness%20Byelaws%20-%202006.pdf$r$, $r$source_of_truth/laws/pdf/cleanliness_byelaws_2006.pdf$r$);
INSERT INTO rules VALUES ($r$mmc:61$r$, $r$mmc$r$, $r$61$r$, 'duty', $r$The Corporation must provide drains, toilets, water, refuse removal, streets, lighting and removal of obstructions and dangerous places$r$, $r$61. Matters to be provided for by the corporation.—It shall be incumbent on the
corporation to make adequate provision, by any means or measures which it is lawfully competent
to them to use or to take, for each of the following matters, namely :—
(a) the construction, maintenance and cleansing of drains and drainage works, and of
public latrines, urinals and similar conveniences ;
4 [(aa) planning for economic and social development ;
(ab) urban forestry, protection of environment and promotion of ecological aspects ; ]
(b) the construction and maintenance of work and means for providing a supply of water
for public and private purposes ;
(c) scavenging and the removal and disposal of excrementitious and other filthy matters,
and of all ashes, refuse and rubbish ;
(d) the reclamation of unhealth localities, the removal of noxious vegetation and
generally the abatement of all nuisances ;
(e) the regulation of places for the disposal of the dead and the provision of new places for
the said purposes ;
(f) the registration of births and deaths ;
5 [(ff) public vaccination in accordance with the provisions of the Bombay Vaccination
Act, 1877 (l of 1877) ;]
(g) measures for preventing and checking the spread of dangerous diseases ;
6 [(gg) establishing and maintaining public hospitals and dispensaries and carrying out
other measures necessary for public medical relief ;]
(h) the construction and maintenance of public markets and slaughter-houses and the
regulation of all markets and slaughter-houses ;
(j) the regulation of offensive and dangerous trades ;
(k) the entertainment of a fire-brigade and the protection of life and property in the case
of fire ;
(l) the securing or removal of dangerous buildings and places ;
(m) the construction, maintenance, alteration and improvement of public streets,
bridges, culverts, causeways and the like 1[and also other measures for ensuing the safe and
orderly passage of vehicular and pedestries traffic on streets] ;
(n) the lighting, watering and cleansing of public streets ;
(o) the removal of obstructions and projections in or upon streets, bridges and other
public places ;
(p) the naming of streets and the numbering of premises ;
(q) maintaining, aiding and suitably accommodating schools for primary education
2[subject always to the grant of building grants by 3[the 4[State] Government] in accordance
with the Government Grant-in-aid Code for the time being in force] ;
(r) the maintenance of a municipal office and of all public monuments and other property
vesting in the corporation ;
5[(s) the obligations imposed by the City of Bombay Municipal (Amendment) Act, 1933,
(Bom. XIII of 1933) upon the corporation arising out of the transfer to the corporation of the
powers, duties, assets and liabilities of the Board of Trustees for the Improvement of the City
of Bombay constituted under the City of Bombay Improvement Trust Transfer Act, 1925
(Bom. XVI of 1925) ;
(t) the improvement of 6[Brihan Mumbai]].$r$, 113, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:257$r$, $r$mmc$r$, $r$257$r$, 'power', $r$The Commissioner may require an owner to repair a private drain, cess-pool, privy or water-closet$r$, $r$2[257. Commissioner may requires repairs, etc., to be made.—(1) when the result of
such inspection and examination as aforesaid is as described in section 256, the Commissioner
may—
(a) by writtien notice require the owner of the premises or the several owners, of the
respective premises in which the drain, ventilation-shaft or pipe, cess-pool, house-gully.
water-closet, privy, latrine, urinal or bathing or washing place is situate, or for the benefit of
which the same has been constructed, erected or set up,
(i) to close or remove the same or any encroachment thereupon or 3[subject to the
proviso to clause (c) of section 258, to remove any projection over the same, or]
(ii) to renew, repair, cover, recover, trap. ventilate, pave and pitch or take such
other order with the same as he shall think fit to direct and to fill in, reinstate and make
good the ground, building or thing opened, broken up or removed for the purpose of such
inspection and examination, and
(b) without notice, close, fill up or demolish any drain by which sullage or sewarge is
carried through, from, into or upon any premises in contravention of any of the provisions of
this Chapter, and the expenses incurred by the Commissioner in so doing shall be paid by
such owner or owners.
(2) Any requisition under clause (a) of sub-section (1) in respect of any drain which has been
constructed, erected or set-up, or which is continued for the sole use and benefit of a property or
for the exclusive use and benefit of two or more properties, may include any extension thereof
beyond such property or properties, if and so far as .such extension has been constructed, erected
or set-up, or is continued for the sole use and benefit of such property or properties].$r$, 250, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:272$r$, $r$mmc$r$, $r$272$r$, 'prohibition', $r$No connection to municipal water works except by an empowered municipal servant$r$, $r$3[272. Making and renewing connection with municipal water works.—(1) No
connection with any municipal water work shall be made or renewed—
(a) except by a municipal officer or servant empowered in that behalf by the
Commissioner; and
(b) until the certificate specified in sub-section (4) has been given.
4[(2) In every case where a new connection with a municipal water work is made or an
existing connection requires renewal, all necessary communication pipes and fittings 5[thereon],
shall be supplied by the Commissioner, and the work of laying and applying such communication-
pipes and fittings shall be executed by municipal agency under the Commissioner’s order ; and the
cost of all such materials and work shall be charged to the-municipal fund.]
(3) 6[Every such communication-pipe and fittings thereon shall vest] in the Corporation and
be maintained at the charge of the municipal fund as a municipal water work.
7[(4) All supply and distributing pipes and cisterns and fittings not being the property of the
Corporation shall be laid and applied under the supervision and to the satisfaction of a Municipal
Officer appointed by the Commissioner in that behalf, who shall give and sign a certificate, free of
charge, when such supply and distributing pipes, cisterns and all necessary fitting have been laid,
applied and executed in a satisfactory manner and when proper and sufficient arrangements have
been made for draining off waste water.]
8[(5) Where any supply or distributing pipe, cistern or such fitting is laid, applied, added to or
altered, or any connection is made in contravention of this section the Commissioner may, with
the previous approval of 9[the Standing Committee] remove such supply or distributing pipe,
cistern, fitting or connection, or additions or alterations thereto, and make good such pipe, cistern,
fitting or connection ; and the owner and occupier of the premises in which or for supply to which
such supply or distributing pipe, cistern or fitting has been laid, applied, added to or altered or
such connection has been made, shall be jointly and severally liable to pay the expenses incurred
by the Commissioner in so doing.]$r$, 257, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:275$r$, $r$mmc$r$, $r$275$r$, 'duty', $r$Owner or occupier must keep private water pipes and fittings clean and in repair$r$, $r$275. Communication-pipes etc., to be kept in efficient repair by owner or occupier
of premises.—
1[(1) It shall be incubent on the owner or occupier of any premises to which a
private water-supply is furnished from any municipal water-work, 2[to keep in a thoroughly clean
condition and to maintain and keep in efficient repair every supply and distributing pipe]
conveying water from the said water-work to such premises and every meter for measuring water,
not being a municipal meter and 3[every cistern and fitting] in or connected with any such pipe, so
as effectually to prevent the water from running to waste.
4[(2) When an occupier of any premises is served with a notice under sub-section (2) of section
278, he may, after giving to the person to whom he is responsible for the payment of his rent
5[three] days notice in writting, himself have to the repairs executed and in such event he shall be
entitled to deduct from any rent due 6[or to become due] by him to such person the actual expenses
incurred by him in complying with the notice served under sub-section (2) of section 278 :
Provided that nothing in this section shall affect the liabilities of parties under leases
executed before the 1st day of April 1918.]$r$, 259, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:282$r$, $r$mmc$r$, $r$282$r$, 'prohibition', $r$No fraudulent or unauthorised use of municipal water$r$, $r$282. Prohibition of fraudulent and unauthorised use of water.—(1) No person shall
fraudulently dispose of any water supplied to him by the corporation.
(2) No person to whom a private supply of water is furnished by the corporation shall, except
when the water supplied is charged for by measurement, permit any person who does not reside
on premises in respect of which water-tax is paid to carry away water from the premises to which
it is supplied.
(3) No person, who does not reside on premises in respect of which water-tax is paid shall
carry away water from any premises to which a private supply is furnished by the corporation,
unless, in any case in which such supply is charged for by measurement, he does so with the
permission of the person to whom such supply is furnished.$r$, 262, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:284$r$, $r$mmc$r$, $r$284$r$, 'prohibition', $r$No wilful or negligent damage to or interference with water works and meters$r$, $r$284. Prohibition of wilful or neglectful acts relating to water works.—
4[(1)] No
person shall wilfuly or negligently—
(a) injure or suffer to be injured any meter belonging to the corporation or any of the
fitting of any such meter ;
(b) break, injure or open any lock, cock, valve, pipe, work, 5[engine, cistern or fitting]
appertaining to any municipal water-work;
(c) flush or draw off the water from any such water-work, thereby causing such water to
be wasted ;
(d) do any act 6[or suffer any act to be done] whereby the water in or derived from any
municipal water-work shall be wasted ;
(e) obstruct, divert or in any way injure or alter any water-main or duct;
1[(f) except with the permission of the Commissioner open, break, injure or tamper with
any lock furnished under section 274A.]
2[(g) misuse the water duly provided by the Corporation for a specific purpose or use the
same for any other purpose, whether specified or not]
3[(2) Whoever contravenes any of the provisions of sub-section (1) shall, on conviction, be
punished,—
(a) for the first offence, with an imprisonment for a term which may extend to one month
or with a fine which shall not be less than one hundred rupees and which may extend upto
one thousand rupees or with both ;
(b) for the second every subsequent offence, with imprisonment for a term which may
extend to six months or with fine which shall not be less than two hundred rupees and which
may extend upto two thousand rupees or with both.]$r$, 262, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:308$r$, $r$mmc$r$, $r$308$r$, 'prohibition', $r$No structure or fixture projecting over or obstructing a street or drain$r$, $r$308. Prohibition of projections upon streets, etc.—(1) No person shall erect, set up or
place against or in front of any premises any structure or fixture, which will—
(a) overhang, jut or project into, or any way encroach upon, or obstruct the safe or
convenient passage of the public along, any street, or
(b) jut or project into or encroach upon any drain or open channel in any street, so as in
any way to interfere with the use or proper working of such drain or channel or to impede the
inspection of cleansing thereof,
(2) Power to require removal of the same.—The Commissioner may, by written notice,
require the owner or occupier of any premises to remove any structure or fixture which has been
erected, set up or placed against, or in front of, the said premises in contravention of this section
1[or of section 196 of the 2[Bombay Municipal Act, 1872 (Bom. III of 1872)] 3[or, of any provision of
law in force on the day immediately preceding the date of the coming into force of the Bombay
Municipal (Extension of Limits) Act, 1950 (Bom. VII of 1950)] 4[or any provision of any law in force
on the day immediately preceding the date of the coming into force of the Bombay Municipal
[Further Extension of Limits and Schedule BBA (Amendment)] Act, 1956 (Bom. LVIII of 1956)] or
to alter the same in such manner as the Commissioner thinks fit to direct.
(3) If the occupier of the said premises removes or alters any structure or fixture in
accordance with such notice, he shall be entitled, unless the structure or fixture was erected, set
up or placed by himself, to credit in account with the owner of the premises for all resonable
expenses incurred by him in complying with the said notice.$r$, 270, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:312$r$, $r$mmc$r$, $r$312$r$, 'prohibition', $r$No structure or fixture that obstructs or encroaches on a street, open channel or drain$r$, $r$312. Prohibition of structures or fixtures which cause obstruction in streets.—(1)
No person shall, except with the permission of the Commissioner under section 310 or 317, erect
or setup any wall, fence, rail, post, step, booth or other structure or fixture in or upon any street or
upon over any open channel, drain, well or tank in any street so as to form an obstruction to, or an
encroachment upon, or a projection over, or to occupy, any portion of such street, channel, drain,
well or tank.
(2) Nothing in this section shall be deemed to apply to any erection or thing to which clause
(c) of section 322 applies.$r$, 272, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:313$r$, $r$mmc$r$, $r$313$r$, 'prohibition', $r$No depositing things or stalls in a street or public place without permission$r$, $r$313. Prohibitions of deposit etc., of things in streets.—(1) No person shall, except with
the written permission of the Commissioner—
(a) place or deposit upon any street or upon any open channel, drain or well, in any
street 2[or in any public place] any stall, chair, bench, box, ladder, bale or other thing so as to
form an obstruction thereto or encroachment thereon ;
(b) project, at a height of less than twelve feet from the surface of the street, any board,
or shelf, beyond the line of the plinth of any building, over any street or over any open
channel, drain, well or tank in any street ;
(c) attach to, or suspend from, any wall or portion of a building abuting on a street, at a
less height than aforesaid anything whatever.
(2) Nothing in clause (a) applies to building-materials.$r$, 272, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:313A$r$, $r$mmc$r$, $r$313A$r$, 'prohibition', $r$No hawking or selling in a public place without a licence$r$, $r$3[313A. Licence for sale in public places.—Except under and in conformity with the
terms and provisions of a licence granted by the Commissioner in this behalf, no person shall
hawk or expose for sale in any public place or in any public street any article whatsoever, whether
it be for human ] consumption or not.]$r$, 272, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:314$r$, $r$mmc$r$, $r$314$r$, 'power', $r$The Commissioner may remove without notice things erected, deposited or hawked against sections 312 or 313A$r$, $r$314. 1[Power to remove without notice anything erected, deposited or hawked in
contravention of section 312 or 313A.].
—The Commissioner may, without notice, cause to be
removed—
(a) any wall, fence, rail, post, step, booth or other structure or fixture which shall be erected
or set up in or upon any street, or upon or over any open channel drain, well or tank contrary to
the provisions of sub-secion (1) of section 312, after the same comes into force 2[in the city or in the
suburbs, after the date of the coming into force of the Bombay Municipal (Extension of Limits)
Act, 1950 (Bom. VII of 1950) 3[or in the extended suburbs after the date of the coming into force of
the Bombay Municipal [Further Extension of Limits and Schedule BBA (Amendment)] Act, 1956
(Bom. LVIII of 1956)] ;
(b) any stall, chair, bench, box, ladder, bale, board or shelf, or any other thing whatever
placed, deposited, projected, attached, or suspended in, upon, from or to any place in
contravention of sub-section (1) of section 313 ;
4[(c) any article whatsoever hawked or exposed for sale in any public place or in any public
street in contravention of the provisions of section 313A and any vehicle, package, box, board,
shelf or any other thing in or on which such article is placed or kept for the purpose of sale.]
5[(d) any person, unauthorisedly occupying or wrongfully in possession of any public land,
from such land together with all the things and material unauthorisedly placed, projected or
deposited on such land by such person :
Provided that, the Commissioner shall, while executing such removal, allow such person to
take away his personal belongings and household articles, such as cooking vessels, bed and
beddings of the family, etc.]$r$, 273, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:316$r$, $r$mmc$r$, $r$316$r$, 'prohibition', $r$No tethering of animals in a public street$r$, $r$316. Prohibition of the tethering of animals in the public streets.—(1) No person shall
tether any animal or cause or permit the same to be tethered by any member of his family or
household, in any public street.
(2) Any animal tethered as aforesaid may be removed by the Commissioner, or by any
municipal officer or servant, and made over to a police officer, or may be removed by a police
officer, who shall deal therewith as with an animal found straying.
Temporary Erections on Streets during Festivals$r$, 273, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:322$r$, $r$mmc$r$, $r$322$r$, 'prohibition', $r$No opening or breaking up a street or depositing building materials without written permission$r$, $r$322. Streets not to be opened or broken up and building materials not to be
deposited therein without permission.—(1) No person other than the Commissioner or a
H 582–35
municipal officer or servant shall, without the written permission of the Commissioner or without
other lawful authority,—
(a) open, break up, displace, take up or make any alteration in, or cause any injury to,
the soil or pavement, or any wall, fence, post, chain or other material or thing forming part of
any street; or
(b) deposit any building materials in any street ;
(c) set-up in any street any scaffold or any temporary erection for the purpose of any
work whatever, or any posts, bars, rails, boards, or other things by way of enclosure, for the
purpose of making mortar or depositing bricks lime, rubbish or other materials.
(2) Any permission granted under clause (b) or clause (c) shall be terminable at the discretion
of the Commissioner, on his giving not less than twenty-four hours written notice of the
termination thereof to the person to whom such permission was granted.
1[(3) Except in cases in which permission has been applied for under clause (b) of sub-section
(1) for the deposit of building materials in any street and no reply has been sent to the applicant
within seven days from the date of the application the Commissioner may without notice, cause to
be removed any building materials, or any scaffold, or any temporary erection, or any posts, bars,
rails, boards or other things by way of enclosure, which have been deposited or set-up in any
street without the permission or authority specified in sub-section (2), or which, have been
deposited or set-up with such permission or authority, have not been removed within the period
specified in the notice issued under sub-section (2)].$r$, 274, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:328$r$, $r$mmc$r$, $r$328$r$, 'prohibition', $r$No sky-sign without written permission$r$, $r$328. Regulations as to sky-signs.—(1) No person shall, without the written permission of
the Commissioner, erect, fix or retain any sky-sign, whether now existing or not, 11 [where a sky-
sign is a poster depicting any scence from a cinematographic film, stage play or other stage
performance, such permission shall not be granted, unless prior scrutiny of such poster is made by
the Commissioner and he is satisfied that the erection or fixing of such poster is not likely to
offend against decency or morality. No permission under this section] shall be granted, or
renewed, for any period exceeding two years from the date of each such permission or renewal:
12 * * * * *
13[Provided that] in any of the following cases a written permission or renewal by the
Commissioner under this section shall become void, namely :—
(a) if any addition to the sky-sign be made except for the purpose of making it secure
under the direction of the municipal 14[city engineer];
(b) if any change be made in the sky-sign, or any part thereof;
(c) if the sky-sign or any part thereof fall either through accident, decay or any other
cause ;
(d) if any addition or alteration be made to, or in, the building or structure upon or over
which the sky-sign is erected, fixed or retained, if such addition or alteration involves the
distribution of the sky-sign or any part thereof;
(e) if the building or structure upon or over which the sky-sign is erected, fixed or
retained become unoccupied or be demolished or destroyed.
(2) Where any sky-sign shall be erected, fixed or retained after the 1[coming into force of this
section in the city or in the suburbs after the coming into force of the Bombay Municipal
(Extension of Limits) Act, 1950 (Bom. VII of 1950)] 2[or in the extended suburbs after the coming
into force of the Bombay Municipal [Further Extension of Limits and Schedule BBA
(Amendment)] Act, 1956 (Bom. LVIII of 1956)] upon or over any land, building or structure save,
and except as permitted as herein before provided, the owner or person in occupation of such land,
building or structure shall be deemed to be the person who has erected, fixed or retained, such
sky-sign in contravention of the provisions of this section, unless he proves that such
contravention was committed by a person not in his employment or under his control, or was
committed without his connivance.
(3) If any sky-sign be erected, fixed or retained contrary to the provisions of this section, or
after permission for the erection, fixing or retention thereof for any period shall have expired or
become void, the Commissioner may, by written notice, require the owner or occupier of the land,
building or structure, upon or over which the sky-sign is erected, fixed or retained, to take down
and remove such sky-sign.
The expression “ sky-sign” shall in this section mean any word, letter, model, sign, device or
representation in the nature of an advertisement, announcement or direction, supported on or
attached to any post, pole, standard frame-work or other support wholly or in part upon or over
any land, building or structure which, or any part of which sky-sign, shall be visible against the
sky from some point in any street and includes all and every part of any such post, pole, standard
frame-work or other support.
The expression “ sky-sign” shall also include any balloon, parachute, or other similar device
employed wholly or in part for the purposes of any advertisement, announcement or direction
upon or over any land, building or structure or upon or over any street, but shall not include—
(a) any flagstaff, pole, vane or weathercock, unless adapted or used wholly or in part for
the purpose of any advertisement, announcement or direction ;
(b) any sign, or any board, frame or other contriance securely fixed to or on the top of the
wall or parapet of any building, or on the cornice or blocking cource of any wall, or to the
ridge of a roof:
Provided that such board, frame or other contrviance be of one continuous face and not
open work, and do not extend in height more than three feet above any part of the wall, or
parapet or ridge to, against, or on which it is fixed or supported ;
(c) any word, letter, model, sign, device or representation as aforesaid, relating
exclusively to the business of a railway company, and place wholly upon or over any railway,
railway station, yard, platform or station approach belonging to a railway company and so
placed that it cannot fall into any street or public place ;
(d) any notice of land or building to be sold, or let, placed upon such land or buildings.]$r$, 277, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:328A$r$, $r$mmc$r$, $r$328A$r$, 'prohibition', $r$No advertisement or hoarding without written permission$r$, $r$1[328A. Regulation and control of advertisements.—(1) No person shall, without the
written permission of the Commissioner, erect, exhibit, fix or retain any advertisement whether
now Regulation existing or not, upon any land, building wall, hoarding or structure. 2[Where an
advertisement depicts any scene from a cinematographic film, stage advertisements, play or other
stage performance, such permission shall not be granted,] unless prior scrutiny of such
advertisement is made by the Commissioner and he is satisfied that the erection or exhibition of
such advertisement is not likely to offend against decency or morality:]
3[Provided that, the power of the Commissioner under this sub-section shall be subject to the
regulations framed in this behalf:]
Provided always that 4[any permission under this section] shall not be necessary in respect of
any advertisement which is not an illuminated advertisement nor a sky-sign and which—
(a) is exhibited within the window of any building ;
(b) relates to the trade or business carried on within the land or building upon which
such advertisement is exhibited or to any sale or letting of such land or building or any effects
therein or to any sale, entertainment or meeting to be held upon or in the same ; 5[or to the
trade or business carried on by the owner of any tram-car, omnibus or other vehicle upon
which such advertisement is exhibited];
(c) relates to the business of any railway company ;
(d) is exhibited within any railway station or upon any wall or other property of a
railway company, except any portion of the surface of such wall or property fronting any
street:
6[Provided also that such permission shall not be necessary for a period of three years—
(i) after the coming into force of the Bombay Municipal (Extension of Limits) Act,
1950 (Bom. VII of 1950) in respect of advertisements upon a site in the suburbs Bom.
which was occupied by advertisements on the first day of January 1950 ;
(ii) after the coming into force of the Bombay Municipal [Further Extension of
Limits and Schedule BBA (Amendment)] Act, 1956 (Bom. LVIII of 1956) in respect of
advertisements upon a site in the extended suburbs which was occupied by
advertisement on the first day of January 1956.]
(2) Where any advertisement shall be erected, exhibited, fixed or retained after three months
from the enactment of this section 7[or, as the case may be, the coming into force of the Bombay
Municipal (Extension of Limits) Act, 1950 (Bom. VII of 1950)] 8[or the cominginto force of the
Bombay Municipal [Further Extension of Limits and Schedule BBA (Amendment)] Act, 1956
(Bom. LVIII of 1956)], upon any land, building, wall hoarding or structure saveand except as
permitted or exempted from permission as herein before provided, the owner or person in
occupation of such land, building, wall, hoarding or structure shall be deemed to be the person
who has erected, exhibited, fixed or retained such advertisement in contravention of the
provisions of this section, unless he proves that such contravention was committed by a person not
in his employment or under his control or was committed without his connivance.
(3) If any advertisement be erected, exhibited, fixed or retained contrary to the provisions of
this section after the written permission for the erection, exhibition, fixing or retention thereof for
any period shall have expired or become void, the Commissioner may by notice in writing, require
1 The heading and new sections 328 and 328A were substituted for the original heading, section 328 by Bom. 7 of 1921, s. 10.
the owner or occupier of the land, building, wall, hoarding or structure upon which the same is
erected, exhibited, fixed or retained, to take down or remove such advertisement.
(4) 1[(a)] The word “structure” in this section shall include 2[a tram-car, omnibus and any
other vehicle and any moveable board] used primarily as an advertisement or an advertising
medium; 3[and
(b) the expression “illuminated advertisement ” in this section shall not include an
illuminated display of goods, if such display—
(i) is of goods merely bearing lables showing the name of the article or of it’s
manufacturer or of both, and
(ii) is made by lighting which is not, in the opinion of the Commissioner, more than is
necessary to make the goods and lables visible at night.]]
Dangerous Places$r$, 279, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:329$r$, $r$mmc$r$, $r$329$r$, 'power', $r$The Commissioner may require a dangerous place to be repaired or enclosed$r$, $r$329. Commissioner to take proceedings for repairing or enclosing dangerous
places.—(1) If any place is, in the opinion of the Commissioner, for want of sufficient repair,
protection or enclosure, or owing to some work being carried on thereupon, dangerous to
passengers along a street, or to persons, other than the owner or occupier of the said place, who
have legal access thereto to the neighbourhood thereof, he may, by notice in writing, require the
owner or occupier thereof to repair, protect or enclose the said place or take such other step as
shall appear to the Commissioner necessary, in order to prevent danger therefrom.
(2) The Commissioner may, before giving any such notice or before the period of any such
notice has expired, take such temporary measures as he thinks fit to prevent danger from the said
place. Any expense incurred by the Commissioner in taking such temporary measures shall be
paid by the owner or occupier of the place to which the said notice refers.$r$, 280, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:331$r$, $r$mmc$r$, $r$331$r$, 'prohibition', $r$No removing or damaging public street lamps$r$, $r$331. Prohibition of removal etc., of lamps.—No person shall, without lawful authority,
take away or wilfully break, throw down or damage—
(a) any lamp, lamp-post or lamp-iron set up in any public street or any municipal market
or building vesting in the corporation;
(b) any electric wire for lighting any such lamp;
(c) any post, pole, standard, stay, strut, brackets or other contrivance for carrying,
suspending or supporting any such electric wire or lamp; and no person shall wilfully
extinguish the light or damage any appurtenance of any such lamp.$r$, 280, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:347$r$, $r$mmc$r$, $r$347$r$, 'prohibition', $r$Building or work must not start before the required notice and period$r$, $r$347. When work may be commenced.—(1) No person shall commence to erect any building
or to execute any such work as is described in section 342—
(a) until he has given noice of his intention as hereinbefore required to erect such
building or execute such work and the Commissioner has either intimated his approval of
such building or work or failed to intimate his disapproval thereof within the period
prescribed in this behalf in section 345 or 346;
1[(aa) until he has given notice to municipal 2[city engineer] of the proposed date of
commencement. Where the commencement does not take place within seven clear days of the
date so notified, the notice shall be deemed not to have been given];
(b) after the expiry of the period of one year prescribed in sections 345 and 346
respectively, for proceeding with the same.
(2) If a person, who is entitled under section 345 or 346 to proceed with any building or work,
fails so to do within the period of one year prescribed in the said sections, respectively, for
proceeding with the same he may at any subsequent time give a fresh notice of his intention to
erect such building or execute such work, and thereupon the provisions hereinbefore contained
shall apply as if such fresh notice were a first notice of such person’s intention.$r$, 286, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:347A$r$, $r$mmc$r$, $r$347A$r$, 'prohibition', $r$A building must not be converted to another purpose without permission$r$, $r$3[347A. Building not to be converted to other purposes without the permission of
the Commissioner.—No person shall, without the written permission of the Commissioner,—
(a) use or permit to be used for human habitation any part of a building not originally
constructed or authorised to be used for that purpose, or
(b) convert into, or use, or permit to be used, as a chawl or building intended to form a
range for separate rooms or lodgers, a building not originally designed or authorised to be so
used.]$r$, 286, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:351$r$, $r$mmc$r$, $r$351$r$, 'power', $r$Proceedings against building or work started contrary to section 347$r$, $r$351. Proceedings to be taken in respect of buildings or work commenced contrary
to section 347.—
11[(1A) The Commissioner shall, by notification in the Official Gazette, designate
an officer of the corporation to be the Designated Officer for the purposes of this section and of
sections 352, 352A and 354A. the Designated Officer shall have jurisdiction over such local area as
may be specified in the notification and different officers may be designated for different local
areas]. If the erection of any building or the execution of any such work as is described in section
342, is commenced contrary to the provisions of 12[section 342 or 347] the 13[Designated Officer],
unless he deems it necessary to take proceedings in respect of such building or work under section
354, shall—
(a) by written notice, require the person who is erecting such building or executing such
work, or has erected such building or executed such work, 1[or who is the owner for the time
being of such building or work] 2[within seven days from the date of service of] such notice, by
a statement in writing subscribed by him or by an agent duly authorized by him in that
behalf and addressed to the 3[Designated Officer] to show sufficient cause why such building
or work shall not be removed, altered, or pulled down ; or
(b) shall require the said person on such day and at such time and place as shall be
specified in such notice to attend personally, or by an agent duly authorized by him in that
behalf, and show sufficient cause why such building or work shall not be removed, altered or
pulled down.
4[Explanation.
— “ To show sufficient cause ” in this sub-section shall mean to prove that the
work mentioned in the said notice is carried out in accordance with the provisions of sections 337
or 342 and section 347 of the Act.]
(2) If such person shall fail to show sufficient cause, to the satisfaction of the Commissioner,
why such building or work shall not be removed, altered or pulled down, the 5[Designated Officer]
6 * * * * may remove, alter or pull down the building or work and the
expenses thereof shall be paid by the said person. 7[In case of removal or pulling down of the
building or the work by the Commissioner, the debries of such building or work together with
other building material, if any, at the sight of the construction, belonging to such person, shall be
seized and disposed of in the prescribed manner and after deducting from the receipts of such sale
or disposal, the expenditure incurred for removal and sale of such debris and material, the surplus
of the receipts shall be returned by the 8[Designated Officer], to the person concerned.]
9[(3) No Court shall stay the proceeding of any public notice including notice for eviction,
demolition or removal from any land or property belonging to the State Government or the
Corporation or any other local authority or any land which is required for any public project or
civil amenities, without first giving the Commissioner reasonable opportunity of representing in
the matter.]$r$, 290, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:354$r$, $r$mmc$r$, $r$354$r$, 'power', $r$Removal or repair of structures that are in ruins, likely to fall or dangerous$r$, $r$354. Removal of structures, etc., which are in ruins or likely to fall.— (1) If it shall at
any time appear to the Commissioner that any structure (including under this expression any
building, wall or other structure and anything affixed to or projecting from any building, wall or
other structure) is in a ruinous condition, or likely to fall, or in any way dangerous to any person
occupying, resorting to or passing by such structure or any other structure or place in the
neighbourhood thereof, the Commissioner may, by written notice, require the owner or occupier of
such structure to pull down, secure or repair such structure 1[subject to the provisions of section
342], of danger therefrom.
(2) The Commissioner may also if he thinks fit, require the said owner or occupier, by the said
notice, either forthwith or before proceeding to pull down, secure or repair the said structure, to
set up a proper and sufficient hoard or fence for the protection of passers by and other persons,
with a convenient platform and hand-rail, if there be room enough for the same and the
Commissioner shall think the same desirable, to serve as a footway for passengers outside of such
hoard or fence.
2[(3) If it shall appear to the Commissioner that any building is dangerous and needs to be
pulled down under sub-section (1), the Commissioner shall call upon the owner, before issuing
notice thereunder, to furnish a statement in writing signed by the owner stating therein the
names of the occupiers of the building known to him or from his record, the area in occupation and
location of premises in occupation, possession of each of the respective occupiers or tenants, as the
case may be.
(4) If he fails to furnish the statement as required by sub-section (3) within the stipulated
period, then the Commissioner shall make a list of the occupants of the said building and carpet
area of the premises in their respective occupation and possession alongwith the details of
location.
(5) The action taken under this section shall not affect the inter-se rights of the owners or
tenants or occupiers, including right of re-occupation in any manner.
Explanation.— For the purposes of this section, ‘‘ the tenant ’’ shall have the same meaning
as assigned to it in clause (15) of section 7 of the Maharashtra Rent Control Act, 1999. (Mah.
XVIII of 2000)].
1[Works unlawfully carried on]$r$, 294, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:354A$r$, $r$mmc$r$, $r$354A$r$, 'power', $r$The Designated Officer may stop unlawful building work$r$, $r$2[354A. Power of [Designated Officer] to stop erection of building or work
commenced or carried on unlawfully.— (1) If the 3[Designated Officer] is satisfied that the
erection of any building or the execution of any such work as is described in section 342 has been
unlawfully commenced or is being unlawfully carried on upon premises, the 4[Designated Officer]
may, by written notice, require the person erecting such building or executing such work to stop
such erection or work 5[forthwith].
6[(2) If the erection of the building or execution of the work is not stopped as required by the
7[Designated Officer], or permission approved by the competent authority in favour of the erection
of the building or execution of the work is not produced within twenty-four hours from the service
of notice referred to in sub-section (1), the 8[Designated Officer] may, without further notice,
remove or pull down the building or work and the expenses thereof shall be paid by the said
person or owner of the building or work. The 9[Designated Officer] may also direct that any person
directing or carrying out such erection or work shall be removed by any police officer from the
place where the building is being erected or the work is being executed.]
10[(3) In addition to the action that the 11[Designated Officer] may take under sub-section (2),
he may, without further notice, cause to be removed any materials, machinery, equipments,
devices or articles used in the process of erection of the building or execution of such work.
(4) If the expenses incurred by the 12[Designated Officer] under sub-sections (2) and (3) are
not paid within one month from the date of demand, such sum as remains unpaid shall be treated,
as arrears of property tax and the procedure prescribed under this Act for recovery of arrears of
property tax shall, mutatis mutandis, apply to the recovery of such unpaid sum.]
13 [Regulation of certain classes of buildings in particular localities$r$, 295, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:368$r$, $r$mmc$r$, $r$368$r$, 'duty', $r$Owners and occupiers must collect refuse and deposit it where and when notified$r$, $r$9[368. Duty of owners and occupiers to collect and deposit dust, etc.— (1) It shall be
incumbent on the owners and occupiers of all premises to cause all dust, ashes, refuse, rubbish and trade
refuse to be collected from their respective premises and to be deposited at such times as the Commissioner,
by public notice, from time to time prescribes in the public receptacle, depot or place provided or appointed
under the last preceding section for the temporary deposit or final disposal thereof.
(2) 10[The Commissioner] may, if he thinks fit, by written notice require the occupier and owner
or either of them of any premises, to cause all dust, ashes, refuse and rubbish, but not trade refuse
to be collected daily, or otherwise periodically, from the said premises and deposited temporarily
upon any place forming the part of the said premises which the Commissioner appoints in this
behalf, and it shall be incumbent on the said occupier and owner or either of them to cause the
said matters to be collected and deposited accordingly.
(3)It shall be incumbent on the owners of all premises to provide receptacles of a size to be
prescribed by the Commissioner for the collection therein of all dust, ashes, refuse, rubbish and
trade refuse to be collected from such premises. Such receptacles shall at all times be kept in good
repair and condition and shall be provided in such number and place and retained in such
positions as the Commissioner may, from time to time, by written notice direct.
(4)It shall also be incumbent on the owners and occupiers or either of them of all premises when
required by the Commissioner by written notice so to do, to employ servants for the purpose of
carrying out and complying with the requirements of sub- sections (1) and (2) of this section.
11[(5) Notwithstanding anything contained in this section, it shall be incumbent on the owner or
occupier of every trade premises to seek the Commissioner’s permission to deposit trade refuse
collected daily or periodically from the premises, temporarily upon any place appointed by the
Commissioner in this behalf. When such permission is granted by the Commissioner, the
applicant shall be allowed to deposit the trade refuse accordingly on payment of such charges as
the Commissioner may, from time to time, fix for temporarily depositing trade refuse upon the
place appointed under sub-section (2) and also such charges as the Commissioner may, from time
to time, fix for transporting and depositing the said trade refuse to the place provided or appointed
under section 367 for the final disposal of such trade refuse :
Provided that, the owner or occupier of any trade premises shall not deposit trade refuse at
any place other than, the places appointed by the Commissioner under sub-section (2) of this
section or provided or appointed by him under section 367, as the case may be.]$r$, 326, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:372$r$, $r$mmc$r$, $r$372$r$, 'prohibition', $r$No letting refuse accumulate or removing it contrary to orders$r$, $r$372. No person,—
(a) Prohibition of failure to remove refuse, etc. when bound to do so.—who is
bound, under section 368 or section 370, to cause the removal of dust, ashes, refuse, 4[rubbish
and trade refuse] or of excrementitious or polluted matter, shall allow the same to
accumulate on his premises for more than twenty-four hours or neglect to cause the same to
be removed to the depot, receptacle or place provided or appointed for the purpose;
(b) Removal of refuse, etc. contrary to orders or without proper precautions.—
shall remove any dust, ashes, refuse 5[rubbish or trade refuse] or any excrementitious or
polluted matter, otherwise than in conformity with the requirements of any public or written
notice at the time being in force under section 368, or use for the removal of any
excrementitious or polluted matters any vehicles or vessel not having a covering proper for
preventing the escape of any portion of the contents thereof or of the stench therefrom;
(c) Failure to clear away any refuse, etc., which drops during removal.—shall,
whilst engaged in the removal of any dust, ashes, refuse 6[rubbish or trade refuse] or of any
excrementitious or polluted matters fail forthwith throughly to sweep and cleanse the spot in
any street upon which, during removal, any portion thereof may fall and entirely to remove
these sweepings ;
(d) Leaving filthcarts etc., unnecessarily in the streets.—shall place or set down in
any street any vehicle or vessel for the removal of excrementitious or polluted matter, or
suffer the same to remain in any street for any greater length of time than is reasonably
necessary;
(e) Throwing or placing refuse etc., in any place not assigned for the purpose.—
shall throw or place any dust, ashes, refuse, 1[rubbish or trade refuse] or any excrementitious
or polluted matter, on any street, or in any place not provided or appointed for this purpose
under section 367 or 368 ;
( f ) Allowing filthy matter to flow or soak from any premises and keeping any
thing thereupon so as to create a nuisance.—who is the owner or occupier of any
building or land, shall allow any filthy matter to flow, soak or be thrown therefrom, or keep or
suffer to be kept therein or thereupon, anything so as to be a nuisance to any person, or
negligently suffer any privy-receptacle or other receptacle or place for the deposit of filthy
matter or rubbish on his premises to be in such a state as to be offensive or injurious to
health;
2[(g) shall deposit the skin or otherwise dispose of the carcass of any dead animal at a
place not provided or appointed for this purpose under section 367.]$r$, 327, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:377$r$, $r$mmc$r$, $r$377$r$, 'power', $r$Neglected premises with rank vegetation or filth: the Commissioner may require clearing$r$, $r$377. Neglected premises.— (1) If it shall appear to the Commissioner that any premises
are over-grown with rank and noisome vegetation or are otherwise in an unwholesome or filthy
condition or, by reason of their not being properly enclosed, are resorted to by the public for
purposes of nature, or are otherwise a nuisance to the neighbouring inhabitants, the
Commissioner may, by written notice, require the owner or occupier of such premises to cleanse,
clear or enclose the same, or with the approval of the 3[ Standing Committee ], may require him to
take such other order with the same as the Commissioner thinks necessary.
4[(1-A) Neglected private streets.—If it shall appear to the Commissioner that any private
street is overgrown with rank and noisome vegetation or is otherwise in an unwholesome or
filthy condition, the Commissioner may by written notice require the owners of the several
premises fronting or adjoining the said street or abutting thereon to cleanse or clear the same, or
with the approval of the 5[ Standing Committee ] require them to take such other order with the
same as the Commissioner may think necessary :
Provided that nothing herein contained shall affect the provision of section 365.]
(2) Provided that in so far as the unwholesome or filthy condition of such premises 6[ or such
street] or such nuisance as abovementioned is caused by the discharge from or by any defect in the
municipal drains or appliances connected therewith, it shall be incumbent on the Commissioner to
cleanse such premises 7[or such street.]$r$, 329, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:377A$r$, $r$mmc$r$, $r$377A$r$, 'power', $r$A leaking roof that is a nuisance: the Commissioner may require repair$r$, $r$8[377A. Nuisance arising from defective roof.— (1) If it shall appear to the
Commissioner that any building or any part of a building is in such a state as to constitute a
nuisance, or to be likely to give rise to one, by reason of rain-water leaking from its roof or any
part of its roof the Commissioner may give a notice in writing to the owner of such building
requiring him to abate the nuisance or to prevent its recurrence within the time and by taking the
measures and doing the acts to be specified in the notice.
(2) If at any time thereafter the Commissioner is of opinion that such a nuisance may recur
he may, notwithstanding that the original nuisance may have been abated by the owner of the
building under sub-section (1) give a further notice in writing to the said owner requiring him to
abate the probable recurrence of the nuisance within the time and in the manner specified in the
notice.
(3) If the owner of the building by whose act, default or sufference such nuisance has arisen
or continues is unknown or cannot be found, the Commissioner may take such measures or cause
such work to be executed or such things to be done as shall in his opinion necessary to abate such
nuisance and to prevent its recurrence.
1[(4) Where the owner of a building fails to comply with any notice requiring him to abate the
nuisance or prevent its recurrence or probable recurrence under sub-section (1) or sub-section (2),
the occupier or occupiers interested may instead of resorting to section 499, seek the approval of
the Commissioner under this section, to execute the required work. For this purpose, the occupiers
shall submit an application to the Commissioner together with the plans and estimates of the
work and pay to the Corporation a sum equal to five per cent of the estimated cost, as fees for
scrutiny and supervision of the work, which shall not be refundable, unless the approval is not
granted. On receipt of such application and payment of such fees, the Commissioner may after
making such inquiry as he deems fit grant the approval on such conditions as he thinks fit. The
occupiers shall then be entitled to execute the work. After completion of the work, the occupiers
shall submit to the Commissioner the accounts together with the vouchers maintained by them,
for certifying reasonable expenses incurred by them for executing the work. After examining the
work executed and the accounts submitted, the Commissioner shall issue a certificate to the
occupiers specifying the amount of reasonable expenses incurred by the occupiers in executing the
work, and the apportionment of the same. Such amount shall include the fees paid to the
Corporation for scrutiny and supervision of the works. The Commissioner shall send a copy of his
certificate to the owner. The occupier shall then be entitled to recover the amount so certified from
the owner and may deduct the same from the rent which from time to time becomes due by them
to the owner :
Provided that, where such work is jointly executed by the occupiers the amount to be
recovered or deducted by each occupier shall bear the same proportion as the rent payable by him
in respect of his premises bears to the amount so certified.
(5) Where the amount specified in any certificate issued by the Commissioner under sub-
section (4) does not exceed the amount of the rent payable by all the occupiers in the building for a
period of three months, the amount so certified and the apportionment of the same shall for all
purposes be final and binding on the owner and the occupiers. In any other case, in case of
dispute, the amount or the apportionment of the same, shall be determined in accordance with the
provisions of section 504].$r$, 329, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:381$r$, $r$mmc$r$, $r$381$r$, 'power', $r$Water collections that breed mosquitoes or are a nuisance may be ordered filled or covered$r$, $r$1[ 381. Filling in of pools, etc. which are a nuisance.—
2[(1) (i) For the purposes of this
section, a nuisance shall include—
(a) any pool, ditch, tank, well, pond, quarryhole, drain, watercourse or any collection of
water ; or
(b) any cistern or other receptacle for water or any article or thing capable of collecting
rain water during the monsoon season whether within or outside a building; or
(c) any land on which water accumulates or is likely to accumulate ; or
(d) any premises or any part of any premises occupied, or unoccupied, or under
construction, reconstruction or demolition; which in the opinion of the Commissioner is, or is
likely to become a breeding place of mosquitoes or which is, in any other respect, a nuisance
as defined in clause (z) of section 3.
(ii) The Commissioner may, by notice in writing, require the person by whose act, default or
sufference, a nuisance arises, exists or continues, or is likely to arise, and the owner, lessee and
occupier of the land, building or premises on which the nuisance arises, exists or continues or is
likely to arise or any one or more of such person, owner, lessee and occupier, to remove,
discontinue or abate the nuisance by taking such measures and by excecuting such work in such
manner and within such period of time as the Commissioner shall prescribe in such notice.
(iii) The Commissioner may also by any notice under clause (ii) or by another notice, served
on such person, owner, lessee and occupier, or on any one or more of them, require them, or any
one or more of them, to take all steps requisite or necessary to prevent a recurrence of the
nuisance and may, if he thinks it desirable, specify any work to be executed or measures to be
carried out for that purpose, and may serve any such further notice notwithstanding that the
nuisance may have been abated or removed if he considers that it is likely to recur :
Provided that if at any time within four months from the date of the service of any such
notice, the nuisance recurs through the failure of the person or persons upon whom such notice
has been served to comply with the requirement contained in such notice, such person or persons
shall be liable without any further notice to the penalties provided in this Act for offences under
this section.
(iv) Where the nuisance arises or exists or is likely to arise or recur in connection with the
construction, reconstruction or demolition of any premises, or any part of any premises, the
Commissioner may in addition to serving any notice on any one or more of the persons mentioned
in clause (ii) serve any such notice on any architect, contractor or other person employed to carry
out such work of construction, reconstruction, or demolition and also on any sub-contractor
employed by such contractor or other person, or any one or more of such contractor, person and
sub-contractor.]
(2) If 1[ any person who, by a requisition made under sub-section (1), is required] to fill up,
cover over or drain off a well, delivers to the Commissioner, within the time prescribed for
compliance therewith, written objections to such requisition, the Commissioner shall report such
objections to the 2[Standing Committee] and shall make further inquiry into the case, and he shall
not institute any prosecution under section 517 for failure to comply with such requisition except
with approval of the 3[the Standing Committee], but the Commisioner may nevertheless, if he
deems the execution of the work called for by such requisition to be of urgent importance, proceed
in accordance with section 489 and, pending 4[the Standing Committee] disposal of the question
whether the said well shall be permanently filled up, covered over or otherwise dealt with, may
cause such well to be securely covered over, so as to prevent the ingress of mosquitoes, and in
every such case the Commissioner shall determine, with the approval of 5[ the Standing
Committee], whether the expenses of any work already done as aforesaid shall be paid by such
6[person], or by the Commissioner out of the municipal funds or shall be shared, and, if so, in what
proportions.]$r$, 336, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:390$r$, $r$mmc$r$, $r$390$r$, 'prohibition', $r$No new factory or workshop using mechanical power without permission$r$, $r$390. Factory, etc., not to be newly established without permission of the
Commissioner.— (1) No person shall newly establish in any premises any factory, workshop or
workplace in which it is intended that steam, water, 1 [electrical] or other mechanical power shall
be employed, without the previous written permission of the Commissioner, 2[nor shall any person
work, or allow to be worked, any such factory, workshop or work-place without such permission]:
3[ Provided that, no such permission shall be required in respect of the factories, workshop or
work-place in the area, notified by the Maharashtra Industrial Development Corporation, within
the jurisdiction of the corporation.]
(2) The Commissioner may refuse to give such permission if he shall be of opinion that the
establishment of such factory, workshop or work-place in the proposed position is objectionable by
reason of the density of the population in the neighbourhood thereof, or will be a nuisance to the
inhabitants of the neighbourhood.
4[(3) If any written permission for the establishment of a factory, workshop or work-place
granted under sub-section (1) be revoked by the Commissioner in the exercise of his powers under
sub-section (3) of section 479, no person shall continue or resume the working or use of such
factory, workshop or work-place until such written permission is renewed or a fresh written
permission is granted by the Commissioner.]$r$, 340, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:394$r$, $r$mmc$r$, $r$394$r$, 'prohibition', $r$Listed articles, animals and trades need a licence$r$, $r$5[394. Certain articles 6[or animals] not to be kept, and certain trades, processes
and operations not to be carried on, without a licence ; and things liable to be seized,
destroyed, etc., to prevent danger or nuisance.— (1) Except under and in accordance with
the terms and conditions of the licence granted by the Commissioner, no person shall,—
(a) keep, or suffer or allow to be kept, in or upon any premises,—
(i) any article specified in Part I of Schedule M ; or,
(ii) any article specified in Part II of Schedule M, in excess of the quantity therein
specified as the maximum quantity ( or where such article is kept alongwith any other
article or articles specified in that Schedule, such other maximum quantity as may be
notified by the Commissioner ) of such article which may at anyone time be kept in or
upon the same premises without a licence ;
(b) keep, or suffer or allow to be kept, in or upon any premises, for sale or for other than
domestic use, any article specified in Part III of Schedule M ;
(c) keep, or suffer or allow to be kept, in or upon any premises, horses, cattle or other
four-footed animals for sale, for letting out on hire or for any purpose for which any charge is
made or any remuneration is received, or for the sale of any produce thereof;
(d) keep or use, or suffer or allow to be kept or used, in or upon any premises, any article
1[or animal] which, in the opinion of the Commissioner, is dangerous to life, health or
property, or likely to create a nuisance either from its nature or by reason of the manner in
which, or the conditions under which, the same is, or is proposed to be, kept or used or
suffered or allowed to be kept or used ;
(e) carry on or allow or suffer to be carried on, in or upon any premises,—
(i) any of the trades specified in Part IV of Schedule M, or any process or operation
connected with any such trade ;
(ii) any trade, process or operation, which, in the opinion of the Commissioner, is
dangerous to life, health or property, or likely to create a nuisance either from its nature
or by reason of the manner in which, or the conditions under which, the same is, or is
proposed to be, carried on ;
(f) carry on within 2[Brihan Mumbai] or use or allow to be used any premises for, the
trade or operation of a carrier.
(2) The State Government may, by notification in the Official Gazette, add to, amend or delete
any item in Schedule M and thereupon, the said Schedule shall be deemed to be amended
accordingly but without prejudice to anything done or omitted to be done before such amendment.
(3) A person shall be deemed—
(a) to have known that keeping any article 3[or animal] or carrying on a trade, process or
operation is, in the opinion of the Commissioner, dangerous or likely to create a nuisance
within the meaning of clause (d) or, as the case may be, paragraph (ii) of clause (e), of sub-
section (1), after written notice to that effect, signed by the Commissioner, has been served on
such person or affixed to the premises to which it relates ;
(b) to keep or to suffer or allow the keeping of an article 4[ or animal] or to carry on or
allow to be carried on a trade, process or operation within the meaning of clause (d), or, as the
case may be, paragraph (ii) of clause (e), of sub-section (1), if he does any act in furtherance of
keeping of such article 5[or animal] or carrying on of such trade, process or operation or is in
any way engaged or concerned therein whether as principal, agent, clerk, master, servant,
workman, handicraftsman, watchman or otherwise.
(4) If it appears to the Commissioner that the keeping of any article, 6[ or animal] or the
carrying on of any trade, process or operation, in or upon any premises, is dangerous or likely to
create a nuisance within the meaning of clause (d), or paragraph (ii) of clause (e), of sub-section
(1), the Commissioner may, by written notice, require the person keeping the article 7[or animal]
or suffering or allowing it to be kept or the person carrying on the trade, process or operation or
allowing it to be carried on, as the case may be, to take such measures (including discontinuance
of the use of the premises for any such purpose) as may be specified by him in such notice in order
to prevent such danger or nuisance ; and if such measures are not taken within the specified time,
the Commissioner may seize and carry away or seal such article 1[or animal] or any machinery or
device used in connection with such trade, process or operation. Any article 2[or animal] or
machinery or device so seized and carried away or sealed may be redeemed, within a period of one
month from the date of seizure, on payment of such sum and subject to such conditions as to
future use or disposition of such article 3[or animal], machinery or device as may be fixed by the
Commissioner in that behalf :
Provided that, if any article 4[or animal] so seized and carried away or sealed is of an
explosive or dangerous nature, the Commissioner may by order in writing cause the same to be
forthwith destroyed or otherwise disposed of, as he thinks fit :
Provided further that, if any article 5[ or animal ] or machinery or device so seized and carried
away or sealed is not claimed and redeemed by the owner or person found in possession thereof,
the Commissioner may by order in writing cause the same to be sold by auction or otherwise
disposed of as he thinks fit, forthwith if the article 6[or animal] is of a perishable nature, and in
any other case after the expiry of the aforesaid period of one month.
The proceeds of the sale or other disposal (if any) shall, after defraying therefrom the cost of
the sale or such disposal, be paid to the owner or person found in possession of the article 7[or
animal] or machinery or device sold or disposed of.
(5) It shall be in the discretion of the Commissioner—
(a) to grant any licence referred to in sub-section (1), subject to such restrictions or
conditions (if any), as he shall think fit to specify, or
(b) for the purposes of ensuring public safety, to withhold any such licence:
Provided that, the Commissioner when withholding any such licence shall record his reasons
in writing for such withholding and furnish the person concerned a copy of his order containing
the reasons for such withholding :
Provided further that, any person aggrieved by an order of the Commissioner under this sub-
section may, within sixty days of the date of such order, appeal to the Chief Judge of the Small
Cause Court, whose decision shall be final.
(6) Every person to whom a licence is granted by the Commissioner under sub-section (5)
shall,—
(a) keep such licence in or upon the premises, if any, to which it relates ;
(b) put up a board outside such premises on a conspicuous part, indicating thereon the
nature of the article 8[ or animal ] kept or the trade, process or operation carried on, in or
upon the premises, the municipal licence number, if any, in respect thereof and the name and
local address of the owner or occupier or person in charge of the premises ;
(c) put proper lable on the packing or container of every licensable article to indicate its
name, contents and hazardous nature.
(7) The Commissioner may from time to time with the approval of 1[the Standing Committee]
specially exempt from the operation of this section any mills for spinning or weaving, cotton, wool,
silk or jute or any other large mill or factory.$r$, 341, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mmc:441G$r$, $r$mmc$r$, $r$441G$r$, 'prohibition', $r$No letting cattle stray in a street or trespass$r$, $r$441G. Penalty for allowing cattle to stray in street or to trespass upon private or
public property.— (1) Whoever in any part of 1[Brihan Mumbai] allows any cattle, which are his
property or in his charge, to stray in any street or to trespass upon any private or public property
shall, on conviction, be punished—
(a) for the first offence, with imprisonment for a term which may extend to one month, or
with fine which may extend to three hundred rupees, or with both :
Provided that, in the absence of special and adequate reasons to the contrary to be
mentioned in the judgement of the Court, the imprisonment shall not be less than fifteen
days and fine shall not be less than one hundred and fifty rupees, and
(b) for the second or subsequent offences, with imprisonment for a term which may
extend to six months, or with fine which may extend to five hundred rupees, or with both:
Provided that, in the absence of special and adequate reasons to the contrary to be mentioned
in the judgement of the Court, the imprisonment shall not be less than three months and fine
shall not be less than two hundred and fifty rupees.
(2) The Magistrate trying an offence under sub-section (1)—
(a) may also, order that the accused shall pay such compensation, not exceeding two
hundred and fifty rupees, as the Magistrate considers reasonable, to any person, for any
damage proved to have been caused to his property or any produce of land by the cattle under
the control of the accused trespassing on his land;
(b) shall also, order that the cattle in respect of which the offence has been committed
shall be branded with such distinguishing mark and in such manner, as may be prescribed by
the Commissioner ;
(c) shall also, order that the cattle in respect of which the offence has been committed, if
already branded with a distinguishing mark as provided above (whether the owner thereof is
the same person or not) shall be forfeited to the State Government.
(3) Any compensation awarded under sub-section (2) may be recovered as if it were a fine
imposed by the Magistrate under this section.
(4) An offence under this section shall be cognizable.]
CHAPTER XVI
VITAL STATISTICS.
Registration of Births and Deaths.$r$, 360, $r$Amendments after 12 November 2020 are not in this text.$r$);
INSERT INTO rules VALUES ($r$mrtp:52$r$, $r$mrtp$r$, $r$52$r$, 'prohibition', $r$No development or change of use of land without or against permission$r$, $r$52. (1) Any person who, whether at his own instance or at the
instance of any other person commences, undertakes or carries out
development or institutes, or changes the use of any land—
(a) without permission required under this Act ; or
(b) which is not in accordance with any permission granted or
in contravention of any condition subject to which such permission
has been granted ;
(c) after the permission for development has been duly revoked ;
or
(d) in contravention of any permission which has been duly
modified,
shall, on conviction, 1[be punished with imprisonment for a term
2[which shall not be less than one month but which may extend to
three years and with fine which shall not be less than two thousand
rupees but which may extend to five thousand rupees, and in the
case of a continuing offence with a further daily fine which may
extend to two hundred rupees] ] for every day during which the
offence continues after conviction for the first commission of the
offence.
(2) Any person who continues to use or allows the use of any
land or building in contravention of the provisions of a Development
plan without being allowed to do so under section 45 or 47, or where
the continuance of such use has been allowed under the section
continues such use after the period for which the use has been
allowed or without complying with the terms and conditions under
which the continuance of such use is allowed, shall on conviction
be punished 3[with fine which may extend to five thousand rupees];
and in the case of a continuing offence, with a further fine which
may extend to one hundred rupees for every day during which such
offence continues after conviction for the first commission of the
offence.$r$, 52, $r$Amendments after July 2011, including to section 53, are not in this text.$r$);
INSERT INTO rules VALUES ($r$mrtp:53$r$, $r$mrtp$r$, $r$53$r$, 'power', $r$The Planning Authority may require unauthorised development to be removed$r$, $r$53. (1) Where any development of land has been carried out as
indicated in sub-section (1) of section 52, the Planning Authority may,
subject to the provisions of this section, 4* * * * serve
on the owner a notice requiring him, within such period, being not
less than one month, as may be specified therein after the service
of the notice, to take such steps as may be specified in the notice,
(a) in cases specified in clause (a) or (c) of sub-section (1) of
section 52, to restore the land to its condition existing before the
said development took place,
44
Maharashtra Regional and Town [1966 : Mah. XXXVII
Planning Act, 1966
(b) in cases specified in clause (b) or (d) of sub-section (1) of
section 52, to secure compliance with the conditions or with the
permission as modified :
Provided that, where the notice requires the discontinuance of any
use of land, the Planning Authority shall serve a notice on the
occupier also.
(2) In particular, such notice may, for purpose of sub-section (1),
require—
(a) the demolition or alteration of any building or works ;
(b) the carrying out on land of any building or other operations ;
or
(c) the discontinuance of any use of land.
(3) Any person aggrieved by such notice may, within the period
specified in the notice and in the manner prescribed, apply for
permission under section 44 for retention on the land of any building
or works or for the continuance of any use of the land, to which
the notice relates, and pending the final determination or withdrawal
of the application, the mere notice itself shall not affect the retention
of buildings or works or the continuance of such use.
(4) The foregoing provisions of this Chapter shall, so far as may
be applicable, apply to an application made under sub-section (3).
(5) If the permission applied for is granted, the notice shall stand
withdrawn ; but if the permission applied for is not granted, the notice
shall stand ; or if such permission is granted for the retention only
of some buildings, or works, or for the continuance of use of only
a part of the land, the notice shall stand withdrawn as respects such
buildings or works or such part of the land, but shall stand as respects
other buildings or works or other parts of the land, as the case may
be; and thereupon, the owner shall be required to take steps specified
in the notice under sub-section (1) as respects such other buildings,
works or part of the land.
(6) If within the period specified in the notice or within the same
period after the disposal of the application under sub-section (4), the
notice or so much of it as stands is not complied with, the Planning
Authority may—
(a) prosecute the owner for not complying with the notice ; and
where the notice requires the discontinuance of any use of land
any other person also who uses the land or causes or permits
the land to be used in contravention of the notice ; and
(b) where the notice requires the demolition or alteration of
any building or works or carrying out of any building or other
operations, itself cause the restoration of the land to its condition
before the development took place and secure compliance with the
conditions of the permission or with the permission as modified
1966 : Mah. XXXVII] Maharashtra Regional and Town
Planning Act, 1966
by taking such steps as the Planning Authority may consider
necessary including demolition or alteration of any building or
works or carrying out of any building or other operations ; and
recover the amount of any expenses incurred by it in this behalf
from the owner as arrears of land revenue.
(7) Any person prosecuted under clause (a) of sub-section (6) shall,
on conviction, 1[be punished with imprisonment for a term 2[which
shall not be less than one month but which may extend to three
years and with fine which shall not be less than two thousand rupees
but which may extend to five thousand rupees, and in the case of
a continuing offence with a further daily fine which may extend to
two hundred rupees] for every day during which such offence continues
after conviction for the first commission of the offence.]$r$, 52, $r$Amendments after July 2011, including to section 53, are not in this text.$r$);
INSERT INTO rules VALUES ($r$trees:8$r$, $r$trees$r$, $r$8$r$, 'prohibition', $r$No felling a tree, which includes damaging it, without the Tree Officer's permission$r$, $r$8. (1) On and after the date on which this Act is brought into force in any urban
area, notwithstanding any custom, usage, contract or law for the time being in force, no
person shall fell any tree or cause any tree to be felled in any land, whether of his
ownership or otherwise, situated within that urban area, except with the previous
permission of the Tree Officer.
1975 : Mah. XLIV] Maharashtra (Urban Areas) Protection and 5
Preservation of Trees Act, 1975
(2) If 1[any person, including an officer of the urban local authority or an officer
of the State Government or the Central Government, proposes] to fell a tree, he shall
apply in writing to the 2[Tree Authority] for permission in that behalf. The application
shall be accompanied by 3[the description of the tree and] a site plan, indicating the
position of the tree required to be felled and the reasons therefor.
4[(3) (a) On receipt of such application, the Tree Authority shall cause the Tree
Officer to personally inspect the tree and hold enquiry and submit a report to the Tree
Authority within a period of thirty days from the date of receipt of such application.
Adequate public notice shall be given by the Tree Officer by advertising in local
newspapers as well as by affixing a notice on a conspicous part of the tree that is required
to be fell. Thereafter, the Tree Authority may give permission with or without conditions
or refuse it, within a period of sixty days from the date of receipt of the application.
However, no tree shall be fell until fifteen days after such permission is given :
Provided that, no such permission shall be refused if, in the opinion of the Tree
Authority, the tree is dead, or diseased or wind-fallen, or it constitutes a danger to life
or property, or obstructs traffic; and if any objection is received against such permission,
the matter shall be placed before the Tree Authority for reconsideration, and a decision
shall be taken within two weeks after giving a hearing to the person who has raised
the objection.
(b) A report of permissions granted by the Tree Authority for felling trees shall be
submitted at least once in six months to the concerned urban local authority in whose
jurisdiction the Tree Authority is functioning.]
5[(4) If the Tree Authority fails to inform the applicant of its decision within sixty
days, from the date of the receipt of the application by it, or if the receipt of the
application has been acknowledged by it within this period, from the date of
acknowledgement of the receipt of the application, the permission applied for shall be
deemed to have been granted.]
(5) Where permission to fell a tree is granted 6[Tree Authority] may grant it subject
to the condition that the applicant shall plant another tree of the same or other 7[suitable
local species] on the same site or other suitable place within thirty days from the date
the tree is felled, or such extended time as the Tree Officer may allow in this behalf.$r$, 6, $r$Later amendments reported (2015 to 2023) are not in this text.$r$);
INSERT INTO rules VALUES ($r$trees:21$r$, $r$trees$r$, $r$21$r$, 'power', $r$Penalty for felling a tree in contravention of the Act$r$, $r$21. 4[(1)] Whoever fells any tree or causes any tree to be felled in contravention
of the provisions 5[of the Act] or without reasonable excuse fails to comply with any order
issued or condition imposed 6[by the Tree Officer or the Tree Authority or voluntarily
obstructs any member of the Tree Authority or the Tree Officer or any officers and
servants subordinate to him in the discharge of their functions under this Act, shall, on
conviction, be punished with the fine of not less than one thousand rupees which may
extend upto five thousand rupees for every offence and also with imprisonment for a term
of not less than one week, which may extend upto one year :
Power to
make rules.
10 Maharashtra (Urban Areas) Protection and Preservation of Trees Act, 1975
[1975 : Mah. XLIV
Provided that, nothing is this section shall apply to the felling of trees on or along
the public roads undertaken by the Public Works Department of the State or Central
Government.]
1[(2) The felling or causing of felling of each tree without the permission of the
Tree Authority shall constitute a separate offence.]$r$, 11, $r$Later amendments reported (2015 to 2023) are not in this text.$r$);
INSERT INTO rules VALUES ($r$defacement:3$r$, $r$defacement$r$, $r$3$r$, 'prohibition', $r$No defacing a place open to public view$r$, $r$3. Whoever by himself or through any other person defaces any place open to
public view shall, on conviction, be punished with imprisonment for a term
which may extend to three months, or with fine which may extend to two thou-
sand rupees, or with both:
Provided that nothing in this section shall apply to any advertisement
which,—
(i) is exhibited with the written permission of the local authority
having jurisdiction over such area in this behalf;
(ii) is exhibited within the window of any building if the advertise-
ment relates to the trade, profession or business carried on in that
building; or
(iii) relates to the trade, profession or business carried on within the
land or building upon or over which such advertisement is exhibited or
to any sale or letting of such land or building or any effects therein or to
any sale, entertainment or meeting to be held on or upon or in the
same; or
(iv) relates to the name of the land or building upon or over which the
advertisement is exhibited, or to the name of the owner or occupier of
such land or building; or
(v) relates to the business of a railway administration and is exhibited
within any railway station or upon any wall or other property of a railway
administration.$r$, 5, NULL);
INSERT INTO rules VALUES ($r$vendors:3$r$, $r$vendors$r$, $r$3$r$, 'duty', $r$Protection for vendors: no eviction until the survey is done and certificates are issued (sub-section 3)$r$, $r$3. (1) The Town Vending Committee shall, within such period and in such manner as
may be specified in the scheme, conduct a survey of all existing street vendors, within the
area under its jursidiction, and subsequent survey shall be carried out at least once in every
five years.
(2) The Town Vending Committee shall ensure that all existing street vendors, identified
in the survey, are accommondated in the vending zones subject to a norm conforming to two
and half per cent. of the population of the ward or zone or town or city, as the case may be,
in accordance with the plan for street vending and the holding capacity of the vending
zones.
(3) No street vendor shall be evicted or, as the case may be, relocated till the survey
specified under sub-section (1) has been completed and the certificate of vending is issued
to all street vendors.$r$, 3, NULL);
INSERT INTO rules VALUES ($r$cleanliness:4.1$r$, $r$cleanliness$r$, $r$4.1$r$, 'prohibition', $r$No littering in a public place$r$, $r$Littering in any public place: No person shall throw or deposit
litter in any occupied/unoccupied public place except in authorized
public or private litter receptacles.$r$, 8, NULL);
INSERT INTO rules VALUES ($r$cleanliness:4.3$r$, $r$cleanliness$r$, $r$4.3$r$, 'prohibition', $r$No throwing litter from vehicles$r$, $r$Litter throwing from vehicles: No person, shall throw or deposit
litter upon any street, road, sidewalk, playground, garden traffic island
or other public place from any vehicles either moving or parked.$r$, 8, NULL);
INSERT INTO rules VALUES ($r$cleanliness:4.5$r$, $r$cleanliness$r$, $r$4.5$r$, 'prohibition', $r$No spitting, urinating, washing, feeding animals or storing things in public places$r$, $r$Creating Public Nuisance: No person shall cook, bathe, spit,
urinate, defecate, feed animal or birds, repair/wash vehicles,
utensils or any other object or keep any type of storage in any
public place except in such public facilities or conveniences
specifically provided for any of these purposes.$r$, 9, NULL);
INSERT INTO rules VALUES ($r$cleanliness:5.7$r$, $r$cleanliness$r$, $r$5.7$r$, 'duty', $r$Construction and demolition waste must be kept and handed over separately$r$, $r$Construction and Demolition waste shall be stored and
delivered separately at such spot and at such time as notified by
Municipal Corporation of Greater Mumbai or its agent from time
to time for collection of such waste. Small generators (household
level) shall be responsible to segregate the construction &
demolition waste at source by contacting a local help-line of
Municipal Corporation of Greater Mumbai or the Agent who shall
then send a vehicle to pick up such segregated construction &
demolition waste on payment of necessary charges by the said
generator and transport this waste to a processing centre. The
details of local Help line of Municipal Corporation of Greater
Mumbai shall be available in the respective Ward Offices of the
Municipal Corporation of Greater Mumbai.$r$, 11, NULL);
INSERT INTO rules VALUES ($r$cleanliness:5.10$r$, $r$cleanliness$r$, $r$5.10$r$, 'prohibition', $r$No burning of solid waste$r$, $r$Burning of waste: Disposal by burning of any type of solid
waste at roadsides, or any private or public property is prohibited.$r$, 12, NULL);
INSERT INTO rule_complaint_types VALUES ($r$mmc:61$r$, 'pothole'), ($r$mmc:61$r$, 'road_footpath_repair'), ($r$mmc:61$r$, 'speed_breaker_crossing'), ($r$mmc:61$r$, 'road_divider'), ($r$mmc:61$r$, 'signage'), ($r$mmc:61$r$, 'traffic_signal'), ($r$mmc:61$r$, 'water_shortage'), ($r$mmc:61$r$, 'water_contaminated'), ($r$mmc:61$r$, 'drain_blocked'), ($r$mmc:61$r$, 'drain_overflow'), ($r$mmc:61$r$, 'storm_drain_cleaning'), ($r$mmc:61$r$, 'nullah_silt'), ($r$mmc:61$r$, 'waterlogging'), ($r$mmc:61$r$, 'sewer_burst'), ($r$mmc:61$r$, 'manhole_sunken'), ($r$mmc:61$r$, 'manhole_noisy'), ($r$mmc:61$r$, 'public_toilet'), ($r$mmc:61$r$, 'street_not_swept'), ($r$mmc:61$r$, 'dead_animal'), ($r$mmc:61$r$, 'dustbin'), ($r$mmc:61$r$, 'light_not_working'), ($r$mmc:61$r$, 'dark_stretch_pole');
INSERT INTO rule_complaint_types VALUES ($r$mmc:257$r$, 'drain_smell'), ($r$mmc:257$r$, 'septic_tank');
INSERT INTO rule_complaint_types VALUES ($r$mmc:272$r$, 'water_illegal_connection');
INSERT INTO rule_complaint_types VALUES ($r$mmc:275$r$, 'water_leak'), ($r$mmc:275$r$, 'tank_overflow');
INSERT INTO rule_complaint_types VALUES ($r$mmc:282$r$, 'water_misuse');
INSERT INTO rule_complaint_types VALUES ($r$mmc:284$r$, 'water_leak'), ($r$mmc:284$r$, 'water_illegal_connection');
INSERT INTO rule_complaint_types VALUES ($r$mmc:308$r$, 'unauthorised_alteration'), ($r$mmc:308$r$, 'monsoon_shed');
INSERT INTO rule_complaint_types VALUES ($r$mmc:312$r$, 'encroachment'), ($r$mmc:312$r$, 'footpath_poles'), ($r$mmc:312$r$, 'monsoon_shed'), ($r$mmc:312$r$, 'structure_on_nullah');
INSERT INTO rule_complaint_types VALUES ($r$mmc:313$r$, 'encroachment'), ($r$mmc:313$r$, 'hawkers'), ($r$mmc:313$r$, 'debris'), ($r$mmc:313$r$, 'unauthorised_workshop'), ($r$mmc:313$r$, 'footpath_poles');
INSERT INTO rule_complaint_types VALUES ($r$mmc:313A$r$, 'hawkers'), ($r$mmc:313A$r$, 'unauthorised_food');
INSERT INTO rule_complaint_types VALUES ($r$mmc:314$r$, 'encroachment'), ($r$mmc:314$r$, 'hawkers');
INSERT INTO rule_complaint_types VALUES ($r$mmc:316$r$, 'stray_cattle');
INSERT INTO rule_complaint_types VALUES ($r$mmc:322$r$, 'unrestored_trench'), ($r$mmc:322$r$, 'debris');
INSERT INTO rule_complaint_types VALUES ($r$mmc:328$r$, 'illegal_banners');
INSERT INTO rule_complaint_types VALUES ($r$mmc:328A$r$, 'illegal_banners');
INSERT INTO rule_complaint_types VALUES ($r$mmc:329$r$, 'manhole_cover_missing'), ($r$mmc:329$r$, 'storm_drain_cover');
INSERT INTO rule_complaint_types VALUES ($r$mmc:331$r$, 'light_not_working'), ($r$mmc:331$r$, 'dark_stretch_pole');
INSERT INTO rule_complaint_types VALUES ($r$mmc:347$r$, 'unauthorised_construction');
INSERT INTO rule_complaint_types VALUES ($r$mmc:347A$r$, 'residential_used_commercially'), ($r$mmc:347A$r$, 'unauthorised_alteration');
INSERT INTO rule_complaint_types VALUES ($r$mmc:351$r$, 'unauthorised_construction'), ($r$mmc:351$r$, 'monsoon_shed'), ($r$mmc:351$r$, 'slum_unauthorised_work');
INSERT INTO rule_complaint_types VALUES ($r$mmc:354$r$, 'dangerous_building');
INSERT INTO rule_complaint_types VALUES ($r$mmc:354A$r$, 'unauthorised_construction'), ($r$mmc:354A$r$, 'slum_unauthorised_work');
INSERT INTO rule_complaint_types VALUES ($r$mmc:368$r$, 'garbage_not_lifted');
INSERT INTO rule_complaint_types VALUES ($r$mmc:372$r$, 'garbage_not_lifted'), ($r$mmc:372$r$, 'debris');
INSERT INTO rule_complaint_types VALUES ($r$mmc:377$r$, 'vegetation_on_road'), ($r$mmc:377$r$, 'mosquitoes_rats');
INSERT INTO rule_complaint_types VALUES ($r$mmc:377A$r$, 'ceiling_leakage');
INSERT INTO rule_complaint_types VALUES ($r$mmc:381$r$, 'uncovered_water'), ($r$mmc:381$r$, 'mosquitoes_rats'), ($r$mmc:381$r$, 'fogging');
INSERT INTO rule_complaint_types VALUES ($r$mmc:390$r$, 'unauthorised_workshop');
INSERT INTO rule_complaint_types VALUES ($r$mmc:394$r$, 'unlicensed_business'), ($r$mmc:394$r$, 'unauthorised_food'), ($r$mmc:394$r$, 'unauthorised_workshop');
INSERT INTO rule_complaint_types VALUES ($r$mmc:441G$r$, 'stray_cattle');
INSERT INTO rule_complaint_types VALUES ($r$mrtp:52$r$, 'unauthorised_construction'), ($r$mrtp:52$r$, 'unauthorised_alteration'), ($r$mrtp:52$r$, 'residential_used_commercially'), ($r$mrtp:52$r$, 'monsoon_shed');
INSERT INTO rule_complaint_types VALUES ($r$mrtp:53$r$, 'unauthorised_construction'), ($r$mrtp:53$r$, 'unauthorised_alteration');
INSERT INTO rule_complaint_types VALUES ($r$trees:8$r$, 'fallen_tree'), ($r$trees:8$r$, 'tree_trimming'), ($r$trees:8$r$, 'tree_basin'), ($r$trees:8$r$, 'cut_branches');
INSERT INTO rule_complaint_types VALUES ($r$trees:21$r$, 'fallen_tree'), ($r$trees:21$r$, 'tree_trimming'), ($r$trees:21$r$, 'tree_basin');
INSERT INTO rule_complaint_types VALUES ($r$defacement:3$r$, 'illegal_banners');
INSERT INTO rule_complaint_types VALUES ($r$vendors:3$r$, 'hawkers');
INSERT INTO rule_complaint_types VALUES ($r$cleanliness:4.1$r$, 'garbage_not_lifted'), ($r$cleanliness:4.1$r$, 'debris');
INSERT INTO rule_complaint_types VALUES ($r$cleanliness:4.3$r$, 'garbage_not_lifted');
INSERT INTO rule_complaint_types VALUES ($r$cleanliness:4.5$r$, 'stray_dogs'), ($r$cleanliness:4.5$r$, 'stray_cats');
INSERT INTO rule_complaint_types VALUES ($r$cleanliness:5.7$r$, 'debris');
INSERT INTO rule_complaint_types VALUES ($r$cleanliness:5.10$r$, 'garbage_not_lifted');
-- migrate:down
DROP TABLE rule_complaint_types, rules, rule_documents; DROP TYPE rule_kind;
