-- Florida law (s. 117.295, F.S.) requires knowledge-based identity proofing for online notarization.
update public.state_rules set identity_method = 'quiz' where state = 'FL';
