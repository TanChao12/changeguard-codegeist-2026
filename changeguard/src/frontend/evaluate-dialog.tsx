import React, { useState } from 'react';
import {
  Button,
  HelperMessage,
  Label,
  LoadingButton,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  SectionMessage,
  Stack,
  Text,
  Textfield,
} from '@forge/react';
import { callBackend, messageOf, unwrap } from './backend';

const DEFAULT_JQL = 'statusCategory != Done AND updated >= -14d ORDER BY updated DESC';

interface EvaluateDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onChosen: (issueKeys: string[]) => void;
}

const DialogContent = ({ onClose, onChosen }: Omit<EvaluateDialogProps, 'isOpen'>) => {
  const [jql, setJql] = useState(DEFAULT_JQL);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState<string>();

  const search = async () => {
    setIsSearching(true);
    setError(undefined);
    try {
      const issueKeys = await unwrap(callBackend('findChanges', { jql }));
      if (issueKeys.length > 0) {
        onChosen(issueKeys);
        return;
      }
      setError('No issues match this search.');
    } catch (cause) {
      setError(messageOf(cause));
    }
    setIsSearching(false);
  };

  return (
    <Modal onClose={onClose}>
      <ModalHeader>
        <ModalTitle>Evaluate changes</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Stack space="space.200">
          <Text>Choose the changes to check. Opening the ChangeGuard panel on an issue also evaluates it.</Text>
          <Stack space="space.050">
            <Label labelFor="change-jql">JQL search</Label>
            <Textfield id="change-jql" name="jql" value={jql} onChange={(event) => setJql(event.target.value)} />
            <HelperMessage>The first 15 matching issues are evaluated.</HelperMessage>
          </Stack>
          {error && (
            <SectionMessage appearance="error">
              <Text>{error}</Text>
            </SectionMessage>
          )}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>
          Cancel
        </Button>
        <LoadingButton appearance="primary" onClick={search} isLoading={isSearching}>
          Evaluate
        </LoadingButton>
      </ModalFooter>
    </Modal>
  );
};

export const EvaluateDialog = ({ isOpen, onClose, onChosen }: EvaluateDialogProps) => (
  <ModalTransition>{isOpen && <DialogContent onClose={onClose} onChosen={onChosen} />}</ModalTransition>
);
